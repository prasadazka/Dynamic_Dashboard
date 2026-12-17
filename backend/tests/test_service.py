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
