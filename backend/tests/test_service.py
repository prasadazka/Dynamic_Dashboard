"""DatasetService.create: the memory-heavy steps run under the heavy slot, Gemini planning after it."""
import weakref
from contextlib import contextmanager

import duckdb

from backend.datasets import service as service_module
from backend.datasets.service import DatasetService
from backend.datasets.store import DatasetStore, LocalBackend
from backend.tests.fixtures import retail_workbook


def _service(tmp_path, llm=None):
    return DatasetService(DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache"), llm)


def test_frames_are_dropped_and_the_heavy_slot_released_before_planning(tmp_path, monkeypatch):
    events: list[str] = []
    frames: list[weakref.ref] = []
    built: list = []
    real_ingest, real_build, real_plan = service_module.ingest_files, service_module.build_database, service_module.plan_dashboard

    def ingest(*args, **kwargs):
        result = real_ingest(*args, **kwargs)
        frames.extend(weakref.ref(t.frame) for t in result.tables)
        events.append("ingest")
        return result

    def build(path, tables):
        real_build(path, tables)
        built.append(path)
        events.append("build")

    def plan(profile, llm):
        events.append("plan")
        assert frames and all(ref() is None for ref in frames), "the DataFrames must be freed before planning"
        assert built and built[0].is_file(), "the database must be built before planning"
        with duckdb.connect(str(built[0]), read_only=True) as con:
            assert con.execute("SELECT count(*) FROM orders").fetchone()[0] == 300
        return real_plan(profile, llm)

    @contextmanager
    def heavy_slot():
        events.append("slot taken")
        yield
        events.append("slot released")

    monkeypatch.setattr(service_module, "ingest_files", ingest)
    monkeypatch.setattr(service_module, "build_database", build)
    monkeypatch.setattr(service_module, "plan_dashboard", plan)
    meta = _service(tmp_path).create([retail_workbook()], heavy_slot=heavy_slot())
    assert events == ["slot taken", "ingest", "build", "slot released", "plan"]
    assert {t["name"] for t in meta["tables"]} == {"orders", "customers", "products"}


def test_create_works_without_a_heavy_slot(tmp_path):
    service = _service(tmp_path)
    meta = service.create([retail_workbook()])
    assert service.dashboard(meta["id"])["kpis"]


# ---------- analytics, preview, get ----------
import time as _time

import pytest

from backend.datasets import insights as insights_module
from backend.datasets.insights import ANALYTICS_VERSION
from backend.datasets.llm import LLMError
from backend.datasets.query import Filter, Query, compile_query
from backend.datasets.service import TableNotFound
from backend.datasets.store import DatasetNotFound
from backend.datasets.models import DatasetProfile
from backend.tests.fakes import EchoNarrator
from backend.tests.fixtures import SAMPLE_FILES, sample_file


@pytest.fixture
def retail_service(tmp_path):
    service = _service(tmp_path)
    dataset_id = service.create([retail_workbook()])["id"]
    return service, dataset_id


def _count_computes(monkeypatch) -> list:
    calls = []
    real = service_module.compute_analytics_with_facts

    def counted(*args, **kwargs):
        calls.append(1)
        return real(*args, **kwargs)

    monkeypatch.setattr(service_module, "compute_analytics_with_facts", counted)
    return calls


def test_analytics_is_narrated_once_saved_and_reused(retail_service, tmp_path, monkeypatch):
    service, dataset_id = retail_service
    service.llm = llm = EchoNarrator()
    computes = _count_computes(monkeypatch)
    first = service.analytics(dataset_id)
    assert first["version"] == ANALYTICS_VERSION and first["narrative"] == "ai"
    assert first["filtered"] is False and first["applied_filters"] == [] and first["skipped_filters"] == []
    assert all(i["headline"].startswith("AI: ") for i in first["insights"]) and len(first["insights"]) >= 3
    assert (tmp_path / "bucket" / "datasets" / dataset_id / "analytics.json").is_file()
    assert service.analytics(dataset_id) == first
    assert len(llm.json_calls) == 1 and len(computes) == 1

    other = DatasetService(DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache2"), EchoNarrator())
    assert other.analytics(dataset_id) == first  # another instance reads the saved file
    assert other.llm.json_calls == [] and len(computes) == 1


def test_analytics_of_an_older_version_is_recomputed(retail_service, monkeypatch):
    service, dataset_id = retail_service
    service.store.write_json(dataset_id, "analytics.json", {"version": ANALYTICS_VERSION - 1})
    computes = _count_computes(monkeypatch)
    assert service.analytics(dataset_id)["version"] == ANALYTICS_VERSION
    assert len(computes) == 1


def test_analytics_without_ai_uses_rule_wording_and_is_saved(retail_service):
    service, dataset_id = retail_service
    result = service.analytics(dataset_id)
    assert result["narrative"] == "rules" and len(result["insights"]) >= 3
    assert service.store.read_json(dataset_id, "analytics.json") == result


def test_analytics_when_the_ai_fails_is_not_saved_but_kept_for_a_while(retail_service, monkeypatch):
    service, dataset_id = retail_service
    service.llm = llm = EchoNarrator(fail=LLMError("down"))
    result = service.analytics(dataset_id)
    assert result["narrative"] == "rules"
    assert service.store.read_json(dataset_id, "analytics.json") is None
    assert service.analytics(dataset_id) is result and len(llm.json_calls) == 1
    monkeypatch.setattr(service_module, "ANALYTICS_RETRY_S", -1)  # the retry window has passed
    llm.fail = None
    assert service.analytics(dataset_id)["narrative"] == "ai"
    assert len(llm.json_calls) == 2


def test_filtered_analytics_are_rule_based_and_cached(retail_service, monkeypatch):
    service, dataset_id = retail_service
    service.llm = llm = EchoNarrator()
    computes = _count_computes(monkeypatch)
    north = [Filter(column="customers.region", op="in", value=["North"])]
    result = service.analytics(dataset_id, north)
    assert result["narrative"] == "rules" and result["filtered"] is True
    assert result["applied_filters"] == [{"column": "customers.region", "op": "in", "value": ["North"]}]
    assert result["base"]["rows"] < 300
    assert service.analytics(dataset_id, [Filter(column="customers.region", op="in", value=["North"])]) is result
    assert len(computes) == 1 and llm.json_calls == []
    monkeypatch.setattr(service_module, "ANALYTICS_CACHE_SIZE", 1)
    service.analytics(dataset_id, [Filter(column="customers.region", op="in", value=["South"])])
    service.analytics(dataset_id, north)  # evicted: computed again
    assert len(computes) == 3


def test_analytics_for_an_unknown_dataset(tmp_path):
    with pytest.raises(DatasetNotFound):
        _service(tmp_path).analytics("x" * 22)


def test_preview(retail_service):
    service, dataset_id = retail_service
    out = service.preview(dataset_id, "customers", 5)
    assert out["columns"][:2] == ["customer_id", "customer_name"] and len(out["rows"]) == 5
    assert len(service.preview(dataset_id, "orders", 1000)["rows"]) == 100
    with pytest.raises(TableNotFound):
        service.preview(dataset_id, "nope")


def test_get_gives_column_stats_and_explore_options(retail_service):
    service, dataset_id = retail_service
    meta = service.get(dataset_id)
    orders = next(t for t in meta["tables"] if t["name"] == "orders")
    amount = next(c for c in orders["columns"] if c["name"] == "total_amount")
    assert amount["min"] > 0 and amount["max"] >= amount["min"] and amount["null_pct"] == 0 and amount["distinct"] > 10
    status = next(c for c in orders["columns"] if c["name"] == "status")
    assert status["top_values"][0] == {"value": "paid", "count": status["top_values"][0]["count"]} and len(status["top_values"]) <= 5
    explore = meta["explore"]
    assert explore["base"] == "orders"
    assert explore["measures"][0] == {"ref": None, "label": "Rows", "aggs": ["count"], "format": "number", "currency": None}
    by_ref = {m["ref"]: m for m in explore["measures"]}
    assert by_ref["orders.total_amount"]["aggs"] == ["sum", "avg", "min", "max"]
    assert by_ref["products.unit_cost"]["aggs"] == ["min", "max"]  # a linked table's value repeats per order
    assert "customers.customer_id" not in by_ref  # the join key appears once, as orders.customer_id
    groups = {g["ref"]: g for g in explore["groups"]}
    assert groups["orders.order_date"]["kind"] == "date" and "month" in groups["orders.order_date"]["grains"]
    assert groups["customers.region"]["kind"] == "dimension"
    # Every option compiles the way the chart builder sends it (labels with spaces as output names).
    profile = DatasetProfile.model_validate(service.store.meta(dataset_id)["profile"])
    for m in explore["measures"]:
        for agg in m["aggs"]:
            for g in explore["groups"]:
                group = {"column": g["ref"], **({"grain": g["grains"][0]} if g["kind"] == "date" else {})}
                compile_query(Query.model_validate({"base": explore["base"], "measures": [{"agg": agg, "column": m["ref"], "as": m["label"]}], "group_by": [group], "limit": 10}), profile)


@pytest.mark.parametrize("name", SAMPLE_FILES)
def test_every_sample_gets_analytics_quickly(tmp_path, name):
    service = _service(tmp_path)
    dataset_id = service.create([sample_file(name)])["id"]
    started = _time.monotonic()
    result = service.analytics(dataset_id)
    assert _time.monotonic() - started < 5, name
    assert len(result["insights"]) >= 3, (name, result["insights"])
