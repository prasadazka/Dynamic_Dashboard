"""DatasetService: upload -> ingest -> profile -> build -> plan -> execute -> store; then dashboard, query and chat."""
from __future__ import annotations

import datetime as dt
import gc
import logging
import tempfile
import time
from contextlib import nullcontext
from pathlib import Path
from typing import Any, ContextManager, Optional

from .chat import ChatResult, answer_question
from .db import build_database, open_readonly, run_query
from .execute import execute_dashboard, filter_options
from .ingest import ingest_files
from .models import DatasetProfile
from .plan import DashboardPlan, plan_dashboard
from .profile import profile_dataset
from .query import Filter, Query, compile_query, describe_query
from .store import DatasetStore, new_dataset_id

log = logging.getLogger(__name__)


class ChatUnavailable(Exception):
    pass


def _public_tables(profile: DatasetProfile) -> list[dict[str, Any]]:
    return [
        {
            "name": t.name,
            "label": t.label,
            "source": t.source,
            "rows": t.rows,
            "columns": [{"name": c.name, "label": c.label, "dtype": c.dtype, "role": c.role, "hint": c.hint} for c in t.columns],
        }
        for t in profile.tables
    ]


class DatasetService:
    def __init__(self, store: DatasetStore, llm, *, max_tables: int = 30, max_rows: int = 500_000):
        self.store = store
        self.llm = llm
        self.max_tables = max_tables
        self.max_rows = max_rows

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
