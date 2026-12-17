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
import json
import threading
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
    assert (tmp_path / "bucket" / "datasets" / dataset_id / f"analytics-v{ANALYTICS_VERSION}-ai.json").is_file()
    assert service.analytics(dataset_id) == first
    assert len(llm.json_calls) == 1 and len(computes) == 1

    other = DatasetService(DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache2"), EchoNarrator())
    assert other.analytics(dataset_id) == first  # another instance reads the saved file
    assert other.llm.json_calls == [] and len(computes) == 1


def _count_reads(service, monkeypatch) -> list:
    names = []
    real = service.store.read_json

    def counted(dataset_id, name):
        names.append(name)
        return real(dataset_id, name)

    monkeypatch.setattr(service.store, "read_json", counted)
    return names


def test_analytics_files_of_other_versions_are_never_read(retail_service, tmp_path, monkeypatch):
    service, dataset_id = retail_service
    stale = {"version": ANALYTICS_VERSION, "narrative": "ai", "insights": [{"headline": "stale"}]}  # says it is current
    for mode in ("ai", "rules"):
        service.store.write_json(dataset_id, f"analytics-v{ANALYTICS_VERSION + 1}-{mode}.json", stale)
        service.store.write_json(dataset_id, f"analytics-v{ANALYTICS_VERSION - 1}-{mode}.json", stale)
    service.store.write_json(dataset_id, f"analytics-v{ANALYTICS_VERSION}-ai.json", stale)  # this service has no AI
    folder = tmp_path / "bucket" / "datasets" / dataset_id
    (folder / "analytics.json").write_text(json.dumps(stale))  # before versioned names
    (folder / f"analytics-v{ANALYTICS_VERSION}.json").write_text(json.dumps(stale))  # before the narrative in the name
    reads = _count_reads(service, monkeypatch)
    computes = _count_computes(monkeypatch)
    result = service.analytics(dataset_id)
    assert result["version"] == ANALYTICS_VERSION and result["insights"] != stale["insights"]
    assert len(computes) == 1 and set(reads) == {f"analytics-v{ANALYTICS_VERSION}-rules.json"}


def test_a_saved_file_that_is_not_its_version_is_recomputed(retail_service, monkeypatch):
    service, dataset_id = retail_service
    service.store.write_json(dataset_id, f"analytics-v{ANALYTICS_VERSION}-rules.json", {"version": ANALYTICS_VERSION - 1})
    computes = _count_computes(monkeypatch)
    assert service.analytics(dataset_id)["version"] == ANALYTICS_VERSION
    assert len(computes) == 1


def test_a_new_analytics_version_is_computed_and_saved_under_its_own_name(retail_service, tmp_path, monkeypatch):
    service, dataset_id = retail_service
    folder = tmp_path / "bucket" / "datasets" / dataset_id
    computes = _count_computes(monkeypatch)
    first = service.analytics(dataset_id)
    assert (folder / f"analytics-v{ANALYTICS_VERSION}-rules.json").is_file()
    monkeypatch.setattr(service_module, "ANALYTICS_VERSION", ANALYTICS_VERSION + 1)  # a release with new analytics
    reads = _count_reads(service, monkeypatch)
    second = service.analytics(dataset_id)
    assert second["version"] == ANALYTICS_VERSION + 1 and first["version"] == ANALYTICS_VERSION
    assert len(computes) == 2 and reads == [f"analytics-v{ANALYTICS_VERSION + 1}-rules.json"] * 2  # before and under the lock
    assert json.loads((folder / f"analytics-v{ANALYTICS_VERSION + 1}-rules.json").read_text())["version"] == ANALYTICS_VERSION + 1
    assert json.loads((folder / f"analytics-v{ANALYTICS_VERSION}-rules.json").read_text()) == first  # left alone
    assert service.analytics(dataset_id) == second and len(computes) == 2


def test_concurrent_first_views_wait_for_one_computation_and_one_ai_call(retail_service, monkeypatch):
    service, dataset_id = retail_service
    entered, release = threading.Event(), threading.Event()

    class SlowNarrator(EchoNarrator):
        def generate_json(self, system, prompt, schema):
            entered.set()
            assert release.wait(10)
            return super().generate_json(system, prompt, schema)

    service.llm = llm = SlowNarrator()
    computes = _count_computes(monkeypatch)
    results = []
    threads = [threading.Thread(target=lambda: results.append(service.analytics(dataset_id))) for _ in range(3)]
    threads[0].start()
    assert entered.wait(10)  # the first request is asking Gemini, holding the dataset's lock
    for t in threads[1:]:
        t.start()
    deadline = _time.monotonic() + 10
    while service._analytics_locks._locks[dataset_id][1] < 3:  # the others wait on that lock
        assert _time.monotonic() < deadline
        _time.sleep(0.01)
    release.set()
    for t in threads:
        t.join(10)
    assert len(results) == 3 and all(r == results[0] for r in results) and results[0]["narrative"] == "ai"
    assert len(llm.json_calls) == 1 and len(computes) == 1


def test_analytics_without_ai_uses_rule_wording_and_is_saved(retail_service):
    service, dataset_id = retail_service
    result = service.analytics(dataset_id)
    assert result["narrative"] == "rules" and len(result["insights"]) >= 3
    assert service.store.read_json(dataset_id, f"analytics-v{ANALYTICS_VERSION}-rules.json") == result
    assert service.store.read_json(dataset_id, f"analytics-v{ANALYTICS_VERSION}-ai.json") is None


def test_analytics_when_the_ai_fails_is_not_saved_but_kept_for_a_while(retail_service, monkeypatch):
    service, dataset_id = retail_service
    service.llm = llm = EchoNarrator(fail=LLMError("down"))
    result = service.analytics(dataset_id)
    assert result["narrative"] == "rules"
    for mode in ("ai", "rules"):  # a rules-only result is never saved while the AI is on
        assert service.store.read_json(dataset_id, f"analytics-v{ANALYTICS_VERSION}-{mode}.json") is None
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


def test_a_rules_result_saved_without_ai_is_not_served_once_ai_is_on(retail_service, tmp_path):
    service, dataset_id = retail_service  # no AI configured at the first view
    folder = tmp_path / "bucket" / "datasets" / dataset_id
    rules = service.analytics(dataset_id)
    assert rules["narrative"] == "rules" and (folder / f"analytics-v{ANALYTICS_VERSION}-rules.json").is_file()
    with_ai = DatasetService(DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache2"), EchoNarrator())
    narrated = with_ai.analytics(dataset_id)
    assert narrated["narrative"] == "ai" and len(with_ai.llm.json_calls) == 1
    assert (folder / f"analytics-v{ANALYTICS_VERSION}-ai.json").is_file()
    without = DatasetService(DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache3"), None)
    assert without.analytics(dataset_id) == rules  # each mode reads only its own file


def test_saved_analytics_are_served_from_memory_without_storage_reads(retail_service, monkeypatch):
    service, dataset_id = retail_service
    first = service.analytics(dataset_id)
    reads = _count_reads(service, monkeypatch)
    metas = []
    real_meta = service.store.meta
    monkeypatch.setattr(service.store, "meta", lambda i: metas.append(i) or real_meta(i))
    assert service.analytics(dataset_id) == first
    assert reads == [] and metas == []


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


def test_preview_cuts_long_text(tmp_path):
    service = _service(tmp_path)
    long = "x" * 500
    meta = service.create([("notes.csv", ("id,amount,note\n" + "".join(f"{i},{i * 3},{long}\n" for i in range(20))).encode())])
    table = meta["tables"][0]["name"]
    out = service.preview(meta["id"], table, 5)
    note = out["columns"].index("note")
    assert all(len(r[note]) == 200 for r in out["rows"])


def test_get_gives_column_stats_and_explore_options(retail_service):
    service, dataset_id = retail_service
    meta = service.get(dataset_id)
    orders = next(t for t in meta["tables"] if t["name"] == "orders")
    amount = next(c for c in orders["columns"] if c["name"] == "total_amount")
    assert amount["min"] > 0 and amount["max"] >= amount["min"] and amount["null_pct"] == 0 and amount["distinct"] > 10
    assert "currency" in amount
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


def test_columns_have_readable_names_for_display(retail_service):
    service, dataset_id = retail_service
    orders = next(t for t in service.get(dataset_id)["tables"] if t["name"] == "orders")
    by_name = {c["name"]: c for c in orders["columns"]}
    assert by_name["total_amount"]["display"] == "Total Amount"
    assert by_name["customer_id"]["display"] == "Customer ID"
    assert by_name["total_amount"]["label"] == next(c.label for t in service._profile(dataset_id).tables if t.name == "orders" for c in t.columns if c.name == "total_amount")
