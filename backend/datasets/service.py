"""DatasetService: upload -> ingest -> profile -> build -> plan -> execute -> store; then dashboard, query and chat."""
from __future__ import annotations

import datetime as dt
import gc
import json
import logging
import tempfile
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager, nullcontext
from pathlib import Path
from typing import Any, ContextManager, Iterator, Optional

from .chat import ChatResult, answer_question
from .db import build_database, open_readonly, quote, run_query
from .execute import execute_dashboard, filter_options
from .ingest import ingest_files
from .insights import ANALYTICS_VERSION, compute_analytics_with_facts, explore_options, narrate
from .models import DatasetProfile
from .plan import DashboardPlan, _pretty, plan_dashboard
from .profile import profile_dataset
from .query import Filter, Query, compile_query, describe_query
from .store import DatasetStore, new_dataset_id

log = logging.getLogger(__name__)


ANALYTICS_CACHE_SIZE = 64  # analytics kept in memory: filtered ones, and unfiltered ones (saved or not)
ANALYTICS_RETRY_S = 600  # an unfiltered result saved without AI wording (the AI failed) is retried after this
MAX_PREVIEW_ROWS = 100
MAX_PREVIEW_CHARS = 200  # a longer text cell is cut in the preview


def analytics_file(narrative: str) -> str:
    """Where this version's unfiltered analytics are saved, worded by "ai" or by "rules". Saved files
    are never replaced (Cloud Storage writes are create-only), so each ANALYTICS_VERSION and narrative
    has its own file: a bump recomputes, and a result saved while the AI was off is not served once it is on."""
    return f"analytics-v{ANALYTICS_VERSION}-{narrative}.json"


class ChatUnavailable(Exception):
    pass


class TableNotFound(Exception):
    pass


def _public_column(c) -> dict[str, Any]:
    return {
        "name": c.name,
        "label": c.label,  # the header as in the file
        "display": _pretty(c.label),  # 'customerName' -> 'Customer Name', as the rest of the page says it
        "dtype": c.dtype,
        "role": c.role,
        "hint": c.hint,
        "null_pct": c.null_pct,  # 0-100
        "distinct": c.distinct,
        "min": c.min,
        "max": c.max,
        "currency": c.currency,
        "top_values": c.top_values[:5],  # [{value, count}]
    }


def _public_tables(profile: DatasetProfile) -> list[dict[str, Any]]:
    return [
        {"name": t.name, "label": t.label, "source": t.source, "rows": t.rows, "columns": [_public_column(c) for c in t.columns]}
        for t in profile.tables
    ]


class _KeyLocks:
    """One lock per key, dropped once no thread holds or waits on it."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._locks: dict[str, list] = {}  # key -> [lock, users]

    @contextmanager
    def __call__(self, key: str) -> Iterator[None]:
        with self._lock:
            entry = self._locks.setdefault(key, [threading.Lock(), 0])
            entry[1] += 1
        try:
            with entry[0]:
                yield
        finally:
            with self._lock:
                entry[1] -= 1
                if entry[1] == 0:
                    self._locks.pop(key, None)


class DatasetService:
    def __init__(self, store: DatasetStore, llm, *, max_tables: int = 30, max_rows: int = 500_000):
        self.store = store
        self.llm = llm
        self.max_tables = max_tables
        self.max_rows = max_rows
        self._analytics_cache: OrderedDict[tuple[str, str], tuple[float, bool, dict[str, Any]]] = OrderedDict()  # (added, retry, result)
        self._analytics_cache_lock = threading.Lock()
        self._analytics_locks = _KeyLocks()

    # ---------- upload ----------
    def create(self, files: list[tuple[str, bytes]], *, heavy_slot: Optional[ContextManager[Any]] = None) -> dict[str, Any]:
        """Process an upload end to end. Raises IngestError for unusable files.

        heavy_slot, if given, is held only while the DataFrames exist (reading, profiling and building
        the DuckDB file): the memory-heavy part. Planning with Gemini, which can take half a minute,
        and the dashboard queries (bounded by db's query slots) run after it is released.
        """
        started = time.monotonic()
        with tempfile.TemporaryDirectory() as tmp:
            db_file = Path(tmp) / "data.duckdb"
            with heavy_slot if heavy_slot is not None else nullcontext():
                profile, warnings = self._build(files, db_file)
                gc.collect()  # free the DataFrames now, even if pandas left reference cycles, before the slot is released
            plan, notes = plan_dashboard(profile, self.llm)
            with open_readonly(db_file) as con:
                dashboard = execute_dashboard(con, profile, plan)
                options = filter_options(con, profile, plan)
            dataset_id = new_dataset_id()
            meta = {
                "id": dataset_id,
                "created_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "title": plan.title,
                "domain": plan.domain,
                "summary": plan.summary,
                "files": [name for name, _ in files],
                "warnings": warnings,
                "notes": notes,
                "profile": profile.model_dump(mode="json"),
                "plan": plan.model_dump(mode="json", by_alias=True, exclude_none=True),
                "dashboard": dashboard,
                "filters": options,
            }
            self.store.save(dataset_id, files, db_file, meta)
        log.info("Dataset %s: %d tables, %d links in %.1fs; notes=%s", dataset_id, len(profile.tables), len(profile.links), time.monotonic() - started, notes)
        return self.get(dataset_id)

    def _build(self, files: list[tuple[str, bytes]], db_file: Path) -> tuple[DatasetProfile, list[str]]:
        """Read the files, profile them and write db_file. The DataFrames live only inside this call."""
        ingest = ingest_files(files, max_tables=self.max_tables, max_rows=self.max_rows)
        profile = profile_dataset(ingest.tables)
        build_database(db_file, ingest.tables)
        return profile, ingest.warnings

    # ---------- read ----------
    def _profile(self, dataset_id: str) -> DatasetProfile:
        return DatasetProfile.model_validate(self.store.meta(dataset_id)["profile"])

    def get(self, dataset_id: str) -> dict[str, Any]:
        meta = self.store.meta(dataset_id)
        profile = DatasetProfile.model_validate(meta["profile"])
        return {
            "id": meta["id"],
            "created_at": meta["created_at"],
            "title": meta["title"],
            "domain": meta["domain"],
            "summary": meta["summary"],
            "files": meta["files"],
            "warnings": meta["warnings"],
            "tables": _public_tables(profile),
            "links": [l.model_dump() for l in profile.links],
            "chat_enabled": self.llm is not None,
            "explore": explore_options(profile),
        }

    def dashboard(self, dataset_id: str, filters: list[Filter] | tuple = ()) -> dict[str, Any]:
        meta = self.store.meta(dataset_id)
        if not filters:
            computed = meta["dashboard"]
        else:
            profile = DatasetProfile.model_validate(meta["profile"])
            plan = DashboardPlan.model_validate(meta["plan"])
            with open_readonly(self.store.db_path(dataset_id)) as con:
                computed = execute_dashboard(con, profile, plan, list(filters))
        return {**computed, "filters": meta["filters"], "applied_filters": [f.model_dump() for f in filters]}

    # ---------- analytics ----------
    def analytics(self, dataset_id: str, filters: list[Filter] | tuple = ()) -> dict[str, Any]:
        """The Analytics tab. Unfiltered: computed on first view, worded by Gemini if configured, saved as
        analytics-v{ANALYTICS_VERSION}-{ai|rules}.json (with an AI only -ai is read and written, without
        one only -rules). Filtered: rule-based wording. Both are kept in an in-memory LRU, checked first."""
        filters = list(filters)
        if filters:
            key = (dataset_id, json.dumps([f.model_dump(mode="json") for f in filters], sort_keys=True, default=str))
            cached = self._cached_analytics(key)
            if cached is None:
                meta = self.store.meta(dataset_id)
                cached = self._compute_analytics(dataset_id, meta, filters, narrated=False)
                self._cache_analytics(key, cached)
            return cached
        mode = "ai" if self.llm is not None else "rules"
        key = (dataset_id, f"v{ANALYTICS_VERSION}-{mode}")
        cached = self._cached_analytics(key)
        if cached is not None:
            return cached
        saved = self._saved_analytics(dataset_id, mode)
        if saved is None:
            with self._analytics_locks(dataset_id):  # concurrent first views compute (and ask Gemini) once
                cached = self._cached_analytics(key)
                if cached is not None:
                    return cached
                saved = self._saved_analytics(dataset_id, mode)
                if saved is None:
                    meta = self.store.meta(dataset_id)
                    result = self._compute_analytics(dataset_id, meta, [], narrated=self.llm is not None)
                    if result["narrative"] == mode:
                        self.store.write_json(dataset_id, analytics_file(mode), result)
                        self._cache_analytics(key, result)
                    else:  # the AI failed: serve the rule-based result for a while, then try again
                        self._cache_analytics(key, result, retry=True)
                    return result
        self._cache_analytics(key, saved)
        return saved

    def _saved_analytics(self, dataset_id: str, mode: str) -> Optional[dict[str, Any]]:
        saved = self.store.read_json(dataset_id, analytics_file(mode))
        return saved if isinstance(saved, dict) and saved.get("version") == ANALYTICS_VERSION and saved.get("narrative") == mode else None

    def _compute_analytics(self, dataset_id: str, meta: dict[str, Any], filters: list[Filter], *, narrated: bool) -> dict[str, Any]:
        profile = DatasetProfile.model_validate(meta["profile"])
        plan = DashboardPlan.model_validate(meta["plan"])
        started = time.monotonic()
        with open_readonly(self.store.db_path(dataset_id)) as con:
            body, facts = compute_analytics_with_facts(con, profile, plan, filters)
        narrative = "rules"
        if narrated:
            worded = narrate(self.llm, facts, {"title": meta.get("title", ""), "domain": meta.get("domain", "")})
            if worded is not None:
                body["insights"], narrative = worded, "ai"
        log.info("Analytics for %s (%d filters) in %.1fs: %d insights (%s)", dataset_id, len(filters), time.monotonic() - started, len(body["insights"]), narrative)
        return {
            "version": ANALYTICS_VERSION,
            "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "narrative": narrative,
            "filtered": body.pop("filtered"),
            "applied_filters": [f.model_dump(mode="json") for f in filters],
            "skipped_filters": body.pop("skipped_filters"),
            **body,
        }

    def _cached_analytics(self, key: tuple[str, str]) -> Optional[dict[str, Any]]:
        with self._analytics_cache_lock:
            entry = self._analytics_cache.get(key)
            if entry is None:
                return None
            if entry[1] and time.monotonic() - entry[0] > ANALYTICS_RETRY_S:
                del self._analytics_cache[key]
                return None
            self._analytics_cache.move_to_end(key)
            return entry[2]

    def _cache_analytics(self, key: tuple[str, str], value: dict[str, Any], retry: bool = False) -> None:
        """Keep value under key; with retry, only for ANALYTICS_RETRY_S (the AI failed: ask it again then)."""
        with self._analytics_cache_lock:
            self._analytics_cache[key] = (time.monotonic(), retry, value)
            self._analytics_cache.move_to_end(key)
            while len(self._analytics_cache) > ANALYTICS_CACHE_SIZE:
                self._analytics_cache.popitem(last=False)

    def preview(self, dataset_id: str, table: str, limit: int = 50) -> dict[str, Any]:
        """The first rows of one table, text cut to MAX_PREVIEW_CHARS. Raises TableNotFound for a table
        not in the dataset, QueryTimeout and QueryError."""
        t = self._profile(dataset_id).table(table)
        if t is None:
            raise TableNotFound(table)
        limit = max(1, min(int(limit), MAX_PREVIEW_ROWS))
        with open_readonly(self.store.db_path(dataset_id)) as con:
            columns, rows, _ = run_query(con, f"SELECT * FROM {quote(t.name)} LIMIT {limit}", max_rows=limit)
        cut = [[v[:MAX_PREVIEW_CHARS] if isinstance(v, str) else v for v in r] for r in rows]
        return {"columns": columns, "rows": cut}

    def query(self, dataset_id: str, q: Query, filters: list[Filter] | tuple = ()) -> dict[str, Any]:
        """Run one structured query. Raises QueryError for invalid queries."""
        profile = self._profile(dataset_id)
        compiled = compile_query(q, profile, list(filters))
        with open_readonly(self.store.db_path(dataset_id)) as con:
            columns, rows, more = run_query(con, compiled.sql, compiled.params)
        return {"columns": columns, "rows": rows, "more_rows": more, "description": describe_query(q, profile)}

    def chat(self, dataset_id: str, question: str, history: list[dict] | tuple = (), filters: list[Filter] | tuple = ()) -> ChatResult:
        if self.llm is None:
            raise ChatUnavailable("The chatbot is not configured on this server.")
        profile = self._profile(dataset_id)
        return answer_question(
            question,
            profile=profile,
            db_path=self.store.db_path(dataset_id),
            llm=self.llm,
            history=history,
            filters=filters,
        )
