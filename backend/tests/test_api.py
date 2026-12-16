import dataclasses
import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.config import Settings
from backend.datasets.llm import LLMBusy
from backend.datasets.store import DatasetStore, LocalBackend
from backend.main import create_app
from backend.tests.fakes import FakeLLM, turn
from backend.tests.fixtures import SAMPLE_FILES, retail_frames, retail_workbook, sample_file


@pytest.fixture
def make_client(tmp_path):
    def _make(llm=None, **overrides):
        settings = dataclasses.replace(
            Settings.from_env(), data_dir=tmp_path / "bucket", cache_dir=tmp_path / "cache", gcs_bucket="", **overrides
        )
        store = DatasetStore(LocalBackend(settings.data_dir), settings.cache_dir)
        return TestClient(create_app(settings, llm=llm, store=store))

    return _make


def _upload(client, *files):
    return client.post("/api/datasets", files=[("files", (name, data, "application/octet-stream")) for name, data in files])


def test_upload_builds_dashboard_for_linked_workbook(make_client):
    client = make_client()
    r = _upload(client, retail_workbook())
    assert r.status_code == 200, r.text
    meta = r.json()
    assert {t["name"] for t in meta["tables"]} == {"orders", "customers", "products"}
    assert {(l["from_table"], l["to_table"]) for l in meta["links"]} == {("orders", "customers"), ("orders", "products")}
    assert meta["chat_enabled"] is False

    assert client.get(f"/api/datasets/{meta['id']}").json()["title"] == meta["title"]
    dash = client.get(f"/api/datasets/{meta['id']}/dashboard").json()
    assert len(dash["kpis"]) >= 4 and len(dash["charts"]) >= 4
    assert not any("error" in item for item in dash["kpis"] + dash["charts"])

    orders = retail_frames()["Orders"]
    total = next(k for k in dash["kpis"] if k["label"] == "Total Amount")
    assert total["value"] == pytest.approx(orders["totalAmount"].sum())


@pytest.mark.parametrize("name", SAMPLE_FILES)
def test_every_sample_file_gets_a_full_dashboard(make_client, name):
    client = make_client()
    meta = _upload(client, sample_file(name)).json()
    dash = client.get(f"/api/datasets/{meta['id']}/dashboard").json()
    assert len(dash["kpis"]) >= 4, name
    assert len(dash["charts"]) >= 4, name
    assert not any("error" in item for item in dash["kpis"] + dash["charts"]), name
    records = next(k for k in dash["kpis"] if k["label"].endswith("records"))
    assert records["value"] == 50


def test_filters_rerun_queries(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    region = next(f for f in client.get(f"/api/datasets/{meta['id']}/dashboard").json()["filters"] if f["column"] == "customers.region")
    choice = region["options"][0]
    filters = json.dumps([{"column": "customers.region", "op": "in", "value": [choice]}])
    dash = client.get(f"/api/datasets/{meta['id']}/dashboard", params={"filters": filters}).json()

    frames = retail_frames()
    merged = frames["Orders"].merge(frames["Customers"], on="customerId")
    total = next(k for k in dash["kpis"] if k["label"] == "Total Amount")
    assert total["value"] == pytest.approx(merged.loc[merged["region"] == choice, "totalAmount"].sum())
    assert dash["applied_filters"][0]["value"] == [choice]
    assert client.get(f"/api/datasets/{meta['id']}/dashboard", params={"filters": "not json"}).status_code == 400


def test_structured_query_endpoint(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    body = {"query": {"base": "orders", "measures": [{"agg": "count"}], "group_by": [{"column": "customers.segment"}]}}
    r = client.post(f"/api/datasets/{meta['id']}/query", json=body)
    assert r.status_code == 200, r.text
    assert sum(row[1] for row in r.json()["rows"]) == 300
    bad = {"query": {"base": "orders", "measures": [{"agg": "sum", "column": "orders.nope"}]}}
    assert client.post(f"/api/datasets/{meta['id']}/query", json=bad).status_code == 400


def test_upload_errors(make_client):
    client = make_client(max_upload_mb=1)
    assert _upload(client, ("a.xls", b"x")).status_code == 400
    assert "save it as .xlsx" in _upload(client, ("a.xls", b"x")).json()["detail"]
    assert _upload(client, ("notes.txt", b"x")).status_code == 400
    assert _upload(client, ("empty.csv", b"")).status_code == 400
    assert _upload(client, ("big.csv", b"a,b\n" + b"1,2\n" * 300_000)).status_code == 413


def test_unknown_dataset_is_404(make_client):
    client = make_client()
    for path in ["/api/datasets/AAAAAAAAAAAAAAAAAAAAAA", "/api/datasets/AAAAAAAAAAAAAAAAAAAAAA/dashboard", "/api/datasets/..%2F..%2Fetc"]:
        assert client.get(path).status_code == 404, path
    assert client.post("/api/datasets/AAAAAAAAAAAAAAAAAAAAAA/chat", json={"question": "hi"}).status_code == 404


def test_chat_round_trip_and_limits(make_client):
    sql = "SELECT count(*) AS n FROM orders"
    llm = FakeLLM(
        plan={},  # planner answer is invalid -> rule-based dashboard
        turns=[
            turn(("run_sql", {"sql": sql})),
            turn(("final_answer", {"answer": "There are **300** orders.", "followups": ["x", "y", "z"]})),
        ],
    )
    client = make_client(llm=llm, chat_per_ip_limit=2)
    meta = _upload(client, retail_workbook()).json()
    assert meta["chat_enabled"] is True
    url = f"/api/datasets/{meta['id']}/chat"
    r = client.post(url, json={"question": "How many orders?"}, headers={"x-forwarded-for": "1.1.1.1"})
    assert r.status_code == 200, r.text
    assert r.json() == {"answer": "There are **300** orders.", "chart": None, "table": None, "sql": [sql], "followups": ["x", "y", "z"]}

    llm.fail = LLMBusy("429")
    assert client.post(url, json={"question": "again"}, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 503
    assert client.post(url, json={"question": "again"}, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 429
    assert client.post(url, json={"question": ""}).status_code == 422


def test_chat_without_ai_is_503(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    r = client.post(f"/api/datasets/{meta['id']}/chat", json={"question": "hi"})
    assert r.status_code == 503


def test_healthz(make_client):
    assert make_client().get("/healthz").json()["status"] == "ok"
