import dataclasses
import json
import threading
import time

import duckdb

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.config import Settings
from backend import main as main_module
from backend.datasets.db import QueryTimeout
from backend.datasets.llm import LLMBusy
from backend.datasets.query import QueryError
from backend.datasets.store import DatasetStore, LocalBackend
from backend.main import create_app
from backend.tests.fakes import FakeLLM, turn
from backend.tests.fixtures import SAMPLE_FILES, retail_frames, retail_workbook, sample_file


@pytest.fixture
def make_client(tmp_path):
    def _make(llm=None, **overrides):
        overrides = {"gcs_bucket": "", "on_cloud_run": False, "trusted_proxy_hops": 1, "cors_origins": [], **overrides}
        settings = dataclasses.replace(Settings.from_env(), data_dir=tmp_path / "bucket", cache_dir=tmp_path / "cache", **overrides)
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


def test_api_health_matches_healthz(make_client):
    # Cloud Run reserves /healthz, so the deployed service is checked at /api/health.
    client = make_client()
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == client.get("/healthz").json() == {"status": "ok", "version": "2.0.0", "ai": False}


# ---------- hardening ----------
def _busy_chat_client(make_client, **overrides):
    """A client whose chat always reaches the LLM and gets 503 (busy), so allowed calls are 503 and limited ones 429."""
    llm = FakeLLM(plan={})
    client = make_client(llm=llm, **overrides)
    meta = _upload(client, retail_workbook()).json()
    llm.fail = LLMBusy("429")
    return client, f"/api/datasets/{meta['id']}/chat"


def test_rate_limit_uses_the_proxy_appended_ip_not_the_spoofable_first_entry(make_client):
    client, url = _busy_chat_client(make_client, chat_per_ip_limit=2)
    codes = [
        client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": f"10.0.0.{i}, 5.5.5.5"}).status_code
        for i in range(3)
    ]
    assert codes == [503, 503, 429]


def test_rate_limit_with_two_trusted_hops(make_client):
    client, url = _busy_chat_client(make_client, chat_per_ip_limit=1, trusted_proxy_hops=2)
    first = client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": "1.1.1.1, 7.7.7.7, 35.0.0.1"})
    second = client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": "2.2.2.2, 7.7.7.7, 35.0.0.1"})
    other = client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": "8.8.8.8, 35.0.0.1"})
    assert (first.status_code, second.status_code, other.status_code) == (503, 429, 503)


def test_rate_limit_falls_back_to_the_peer_without_enough_forwarded_entries(make_client):
    client, url = _busy_chat_client(make_client, chat_per_ip_limit=1, trusted_proxy_hops=2)
    assert client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 503
    assert client.post(url, json={"question": "hi"}, headers={"x-forwarded-for": "2.2.2.2"}).status_code == 429


def test_chat_without_ai_does_not_use_rate_limit_slots(make_client):
    client = make_client(chat_per_ip_limit=1)
    meta = _upload(client, retail_workbook()).json()
    codes = [client.post(f"/api/datasets/{meta['id']}/chat", json={"question": "hi"}).status_code for _ in range(3)]
    assert codes == [503, 503, 503]


def _date_column(meta, table):
    return next(f"{t['name']}.{c['name']}" for t in meta["tables"] if t["name"] == table for c in t["columns"] if c["dtype"] == "date")


def test_query_bad_input_is_a_client_error(make_client, monkeypatch):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/query"
    base = {"base": "orders", "measures": [{"agg": "count"}]}

    r = client.post(url, json={"query": {**base, "filters": [{"column": _date_column(meta, "orders"), "op": ">", "value": ["soon"]}]}})
    assert r.status_code == 400, r.text
    r = client.post(url, json={"query": base, "filters": [{"column": "customers.region", "op": "in", "value": [{"a": 1}]}]})
    assert r.status_code in (400, 422), r.text
    r = client.post(url, json={"query": {**base, "limit": -1}})
    assert r.status_code in (400, 422), r.text

    def boom(*args, **kwargs):
        raise duckdb.BinderException("Binder Error: SELECT secret_sql FROM orders")

    monkeypatch.setattr("backend.datasets.service.run_query", boom)
    r = client.post(url, json={"query": base})
    assert r.status_code == 400
    assert "secret_sql" not in r.text and "Binder" not in r.text

    def slow(*args, **kwargs):
        raise QueryTimeout("The query took longer than 10 seconds: SELECT secret_sql")

    monkeypatch.setattr("backend.datasets.service.run_query", slow)
    r = client.post(url, json={"query": base})
    assert r.status_code == 504
    assert r.json()["detail"].startswith("The query took too long")
    assert "secret_sql" not in r.text


def test_payload_caps(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    chat = f"/api/datasets/{meta['id']}/chat"
    query = f"/api/datasets/{meta['id']}/query"
    one = {"column": "customers.region", "op": "in", "value": ["North"]}

    too_many_sql = {"question": "hi", "history": [{"question": "q", "answer": "a", "sql": ["SELECT 1"] * 6}]}
    assert client.post(chat, json=too_many_sql).status_code == 422
    too_long_sql = {"question": "hi", "history": [{"question": "q", "answer": "a", "sql": ["x" * 4001]}]}
    assert client.post(chat, json=too_long_sql).status_code == 422
    long_answer = {"question": "hi", "history": [{"question": "q", "answer": "a" * 8001}]}
    assert client.post(chat, json=long_answer).status_code == 422
    assert client.post(chat, json={"question": "hi", "filters": [one] * 21}).status_code == 422

    base = {"base": "orders", "measures": [{"agg": "count"}]}
    assert client.post(query, json={"query": base, "filters": [one] * 21}).status_code == 422
    assert client.post(query, json={"query": {**base, "filters": [one] * 21}}).status_code == 422
    many_values = {**one, "value": [f"v{i}" for i in range(101)]}
    assert client.post(query, json={"query": base, "filters": [many_values]}).status_code == 422
    assert client.post(query, json={"query": base, "filters": [one] * 20}).status_code == 200


def test_dashboard_filters_param_is_bounded(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/dashboard"
    one = {"column": "customers.region", "op": "in", "value": ["North"]}
    for bad in ["[" * 4001 + "]" * 4001, "[" * 3000 + "]" * 3000, json.dumps([one] * 21), json.dumps({"a": 1}), json.dumps([{**one, "value": [{"x": 1}]}])]:
        assert client.get(url, params={"filters": bad}).status_code == 400
    assert client.get(url, params={"filters": json.dumps([one])}).status_code == 200


def test_upload_rejects_an_oversized_content_length_before_parsing(make_client, monkeypatch):
    client = make_client(max_upload_mb=1)

    def no_parse(*args, **kwargs):
        raise AssertionError("the body must not be parsed")

    monkeypatch.setattr("starlette.requests.Request.form", no_parse)
    r = client.post(
        "/api/datasets",
        content=b"--x\r\n",
        headers={"content-type": "multipart/form-data; boundary=x", "content-length": str(50 * 1024 * 1024)},
    )
    assert r.status_code == 413


BUSY_UPLOADS = "The server is busy with other uploads. Please try again in a minute."


def test_upload_waits_for_the_heavy_slot_and_503s_when_the_wait_times_out(make_client):
    client = make_client(max_concurrent_uploads=1, upload_queue_wait_s=0.05)
    slots = client.app.state.upload_slots
    assert slots.acquire(blocking=False)
    try:
        r = _upload(client, sample_file(SAMPLE_FILES[0]))
        assert r.status_code == 503
        assert r.json()["detail"] == BUSY_UPLOADS
    finally:
        slots.release()
    assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 200
    for sem in (slots, client.app.state.pending_uploads):  # the uploads gave their slots back
        assert sem.acquire(blocking=False)
        sem.release()


def test_upload_that_waits_briefly_for_the_heavy_slot_succeeds(make_client):
    client = make_client(max_concurrent_uploads=1, upload_queue_wait_s=10)
    slots = client.app.state.upload_slots
    assert slots.acquire(blocking=False)
    threading.Timer(0.3, slots.release).start()
    assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 200


class _BlockingPlanner(FakeLLM):
    """Gemini stand-in whose planning call blocks until the test releases it."""

    def __init__(self):
        super().__init__(plan={})  # invalid plan -> rule-based dashboard
        self.arrived = threading.Semaphore(0)
        self.release = threading.Event()

    def generate_json(self, system, prompt, schema):
        self.arrived.release()
        assert self.release.wait(30), "the test never released the planner"
        return super().generate_json(system, prompt, schema)


def test_second_upload_is_built_while_the_first_waits_for_gemini(make_client):
    llm = _BlockingPlanner()
    # A short queue wait: if planning held the heavy slot, the second upload would 503 quickly.
    client = make_client(llm=llm, max_concurrent_uploads=1, max_pending_uploads=4, upload_queue_wait_s=0.5)
    results: dict[str, object] = {}

    def upload(key, name):
        results[key] = _upload(client, sample_file(name))

    first = threading.Thread(target=upload, args=("first", SAMPLE_FILES[0]))
    second = threading.Thread(target=upload, args=("second", SAMPLE_FILES[1]))
    try:
        first.start()
        assert llm.arrived.acquire(timeout=30), "the first upload never reached planning"
        second.start()
        # The second upload reaches planning only after its own heavy phase, which ran while the first was planning.
        deadline = time.monotonic() + 30
        reached = False
        while not reached and second.is_alive() and time.monotonic() < deadline:
            reached = llm.arrived.acquire(timeout=0.1)
        assert reached or llm.arrived.acquire(timeout=0.1), f"the second upload never reached planning: {getattr(results.get('second'), 'text', None)}"
    finally:
        llm.release.set()
        first.join(30)
        second.join(30)
    assert results["first"].status_code == 200, results["first"].text
    assert results["second"].status_code == 200, results["second"].text


def test_uploads_beyond_max_pending_get_503_at_once(make_client, monkeypatch):
    client = make_client(max_pending_uploads=1, upload_queue_wait_s=60)
    pending = client.app.state.pending_uploads
    assert pending.acquire(blocking=False)

    def no_parse(*args, **kwargs):
        raise AssertionError("the body must not be parsed")

    try:
        with monkeypatch.context() as m:
            m.setattr("starlette.requests.Request.form", no_parse)
            started = time.monotonic()
            r = _upload(client, sample_file(SAMPLE_FILES[0]))
            assert time.monotonic() - started < 5
        assert r.status_code == 503 and r.json()["detail"] == BUSY_UPLOADS
    finally:
        pending.release()
    assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 200


def test_upload_without_files_is_a_client_error(make_client):
    client = make_client()
    r = client.post("/api/datasets", data={"other": "x"})
    assert r.status_code in (400, 422)


@pytest.fixture
def spa_client(make_client, tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>INDEX</html>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log('APP')", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("SECRET", encoding="utf-8")
    monkeypatch.setattr(main_module, "FRONTEND_DIST", dist)
    return make_client()


def test_spa_serves_assets_and_index(spa_client):
    assert "APP" in spa_client.get("/assets/app.js").text
    for path in ["/", "/d/abc", "/assets/missing.js"]:
        r = spa_client.get(path)
        assert r.status_code == 200 and "INDEX" in r.text, path


@pytest.mark.parametrize(
    "path", ["/..%2Fsecret.txt", "/assets/..%2F..%2Fsecret.txt", "/%2e%2e/secret.txt", "/..%5Csecret.txt", "/C:%5CWindows%5Cwin.ini", "/c:/windows/win.ini"]
)
def test_spa_never_serves_files_outside_the_build(spa_client, path):
    r = spa_client.get(path)
    assert "SECRET" not in r.text
    assert r.status_code in (200, 404)
    if r.status_code == 200:
        assert "INDEX" in r.text


def test_spa_odd_paths_are_not_server_errors(spa_client):
    for path in ["/%00", "/assets/%00app.js", "/" + "a" * 5000]:
        r = spa_client.get(path)
        assert r.status_code in (200, 404), path
        if r.status_code == 200:
            assert "INDEX" in r.text


def test_unknown_api_paths_are_json_404(spa_client):
    for path in ["/api", "/api/nope", "/api/datasets/x/y/z"]:
        r = spa_client.get(path)
        assert r.status_code == 404, path
        assert r.headers["content-type"].startswith("application/json"), path


def test_hashed_assets_are_cached_for_good_and_index_is_revalidated(spa_client):
    r = spa_client.get("/assets/app.js")
    assert r.status_code == 200 and r.headers["cache-control"] == "public, max-age=31536000, immutable"
    for path in ["/", "/index.html", "/d/abc/analytics", "/assets/missing.js"]:
        r = spa_client.get(path)
        assert "INDEX" in r.text and r.headers["cache-control"] == "no-cache", path


def test_large_responses_are_gzipped_when_accepted(spa_client, tmp_path):
    (tmp_path / "dist" / "assets" / "big.js").write_text("console.log('BIG');\n" * 2000, encoding="utf-8")
    r = spa_client.get("/assets/big.js", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200 and r.headers["content-encoding"] == "gzip"
    assert r.text.count("BIG") == 2000  # the client decompressed it
    assert int(r.headers["content-length"]) < 2000  # 40 KB of JS compresses to well under 2 KB
    assert r.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert "content-encoding" not in spa_client.get("/assets/big.js", headers={"Accept-Encoding": "identity"}).headers
    # Small responses are left alone.
    assert "content-encoding" not in spa_client.get("/assets/app.js", headers={"Accept-Encoding": "gzip"}).headers


def test_api_json_is_gzipped_and_never_cached(make_client):
    client = make_client()
    r = _upload(client, retail_workbook())  # a multipart upload still works under the middleware
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    dash = client.get(f"/api/datasets/{r.json()['id']}/dashboard", headers={"Accept-Encoding": "gzip"})
    assert dash.status_code == 200 and dash.headers["content-encoding"] == "gzip"
    assert dash.headers["cache-control"] == "no-store"
    assert len(dash.json()["kpis"]) >= 4
    assert client.get("/api/health").headers["cache-control"] == "no-store"
    assert client.get("/api/nope").headers["cache-control"] == "no-store"


def test_api_health_is_not_shadowed_by_the_spa(spa_client):
    r = spa_client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"
    assert spa_client.get("/api/healthz").status_code == 404


def test_cors_is_off_by_default_and_configurable(make_client):
    preflight = {"origin": "https://evil.example", "access-control-request-method": "POST"}
    r = make_client().get("/healthz", headers={"origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    client = make_client(cors_origins=["https://app.example"])
    assert client.get("/healthz", headers={"origin": "https://app.example"}).headers["access-control-allow-origin"] == "https://app.example"
    assert "access-control-allow-origin" not in client.options("/api/datasets", headers=preflight).headers


def test_cloud_run_needs_a_bucket_and_hides_docs(make_client, monkeypatch):
    with pytest.raises(RuntimeError, match="GCS_BUCKET"):
        make_client(on_cloud_run=True)
    client = make_client(on_cloud_run=True, gcs_bucket="some-bucket")
    # With a built SPA these paths fall through to index.html; either way no docs or schema are served.
    assert "swagger" not in client.get("/docs").text.lower()
    assert '"openapi"' not in client.get("/openapi.json").text
    assert '"openapi"' in make_client().get("/openapi.json").text


def test_settings_from_env(monkeypatch):
    monkeypatch.setenv("K_SERVICE", "savant")
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    monkeypatch.setenv("MAX_CONCURRENT_UPLOADS", "3")
    monkeypatch.setenv("CORS_ORIGINS", " https://a.example , ,https://b.example")
    monkeypatch.delenv("GOOGLE_CLOUD_PROJECT", raising=False)
    s = Settings.from_env()
    assert s.on_cloud_run is True
    assert s.trusted_proxy_hops == 2 and s.max_concurrent_uploads == 3
    assert s.cors_origins == ["https://a.example", "https://b.example"]
    assert s.gcp_project is None
    monkeypatch.delenv("K_SERVICE")
    monkeypatch.delenv("TRUSTED_PROXY_HOPS")
    monkeypatch.delenv("MAX_CONCURRENT_UPLOADS")
    monkeypatch.delenv("CORS_ORIGINS")
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "my-project")
    s = Settings.from_env()
    assert (s.on_cloud_run, s.trusted_proxy_hops, s.max_concurrent_uploads, s.cors_origins, s.gcp_project) == (False, 1, 1, [], "my-project")


def test_upload_without_content_length_is_still_bounded(make_client):
    client = make_client(max_upload_mb=1)

    def body():
        yield b"--x\r\nContent-Disposition: form-data; name=\"files\"; filename=\"big.csv\"\r\n\r\n"
        for _ in range(40):
            yield b"1,2\n" * 16_384  # 64 KiB each, 2.5 MiB in all
        yield b"\r\n--x--\r\n"

    r = client.post("/api/datasets", content=body(), headers={"content-type": "multipart/form-data; boundary=x"})
    assert r.status_code == 413
    assert client.app.state.upload_slots.acquire(blocking=False)
    client.app.state.upload_slots.release()


# ---------- final review: upload limits, busy queries, clean errors ----------
def test_uploads_are_rate_limited_per_visitor_and_overall(make_client):
    client = make_client(upload_per_ip_limit=2, upload_global_limit=3)
    data = sample_file(SAMPLE_FILES[0])
    codes = [_upload(client, data).status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    r = _upload(client, data)
    assert r.json()["detail"] == "Too many uploads. Please try again later."
    other = {"x-forwarded-for": "9.9.9.9"}
    assert client.post("/api/datasets", files=[("files", data)], headers=other).status_code == 200
    assert client.post("/api/datasets", files=[("files", data)], headers={"x-forwarded-for": "8.8.8.8"}).status_code == 429  # global cap


def test_upload_limit_is_checked_before_the_body_is_read(make_client, monkeypatch):
    client = make_client(upload_per_ip_limit=0)

    def no_parse(*args, **kwargs):
        raise AssertionError("the body must not be parsed")

    monkeypatch.setattr("starlette.requests.Request.form", no_parse)
    assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 429


def test_busy_uploads_do_not_use_up_the_upload_limit(make_client):
    client = make_client(upload_per_ip_limit=1)
    pending = client.app.state.pending_uploads
    while pending.acquire(blocking=False):  # every upload place taken
        pass
    try:
        assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 503
    finally:
        for _ in range(client.app.state.settings.max_pending_uploads):
            pending.release()
    assert _upload(client, sample_file(SAMPLE_FILES[0])).status_code == 200


def test_busy_queries_are_503(make_client, monkeypatch):
    from backend.datasets import db

    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    one = json.dumps([{"column": "customers.region", "op": "in", "value": ["North"]}])

    def busy(*args, **kwargs):
        raise db.QueryBusy("all query slots are taken")

    monkeypatch.setattr("backend.datasets.execute.run_query", busy)
    monkeypatch.setattr("backend.datasets.service.run_query", busy)
    r = client.get(f"/api/datasets/{meta['id']}/dashboard", params={"filters": one})
    assert r.status_code == 503 and "busy" in r.json()["detail"] and "slots" not in r.text
    r = client.post(f"/api/datasets/{meta['id']}/query", json={"query": {"base": "orders", "measures": [{"agg": "count"}]}})
    assert r.status_code == 503 and "busy" in r.json()["detail"]


def test_storage_and_database_failures_are_clean_json_errors(make_client, monkeypatch):
    from google.api_core.exceptions import Forbidden, ServiceUnavailable

    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    one = json.dumps([{"column": "customers.region", "op": "in", "value": ["North"]}])
    store = client.app.state.datasets.store
    for exc in (ServiceUnavailable("gs://secret-bucket down"), Forbidden("secret-bucket denied")):
        def fail(*args, _exc=exc, **kwargs):
            raise _exc

        monkeypatch.setattr(store, "meta", fail)
        r = client.get(f"/api/datasets/{meta['id']}")
        assert r.status_code == 503 and "secret" not in r.text and r.json()["detail"]
    monkeypatch.undo()

    def broken(*args, **kwargs):
        raise duckdb.IOException("IO Error: could not open C:/secret/data.duckdb")

    monkeypatch.setattr("backend.datasets.service.open_readonly", broken)
    r = client.get(f"/api/datasets/{meta['id']}/dashboard", params={"filters": one})
    assert r.status_code == 500 and "secret" not in r.text and r.json()["detail"]
    monkeypatch.setattr("backend.datasets.service.build_database", broken)
    r = _upload(client, sample_file(SAMPLE_FILES[0]))
    assert r.status_code == 500 and "secret" not in r.text and r.json()["detail"]


def test_query_endpoint_caps_measures_and_groups(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/query"
    many = [{"agg": "count", "as": f"n{i}"} for i in range(11)]
    assert client.post(url, json={"query": {"base": "orders", "measures": many}}).status_code == 422
    groups = [{"column": "orders.status"}] * 11
    assert client.post(url, json={"query": {"base": "orders", "measures": [{"agg": "count"}], "group_by": groups}}).status_code == 422
    assert client.post(url, json={"query": {"base": "orders", "measures": many[:10], "group_by": groups[:1]}}).status_code == 200


def test_resource_settings_defaults_and_env(monkeypatch):
    names = ("MAX_CONCURRENT_UPLOADS", "CACHE_MAX_MB", "MAX_CONCURRENT_QUERIES", "UPLOAD_PER_IP_LIMIT", "UPLOAD_GLOBAL_LIMIT", "MAX_PENDING_UPLOADS", "UPLOAD_QUEUE_WAIT_S")
    for name in names:
        monkeypatch.delenv(name, raising=False)
    s = Settings.from_env()
    assert (s.max_concurrent_uploads, s.cache_max_mb, s.max_concurrent_queries, s.upload_per_ip_limit, s.upload_global_limit) == (1, 256, 3, 20, 200)
    assert (s.max_pending_uploads, s.upload_queue_wait_s) == (4, 60)
    monkeypatch.setenv("MAX_CONCURRENT_QUERIES", "5")
    monkeypatch.setenv("UPLOAD_PER_IP_LIMIT", "7")
    monkeypatch.setenv("UPLOAD_GLOBAL_LIMIT", "70")
    s = Settings.from_env()
    assert (s.max_concurrent_queries, s.upload_per_ip_limit, s.upload_global_limit) == (5, 7, 70)
    with pytest.raises(RuntimeError):
        dataclasses.replace(s, max_concurrent_queries=0, gcs_bucket="b").check()


def test_upload_queue_settings_from_env_and_checks(monkeypatch):
    monkeypatch.setenv("MAX_PENDING_UPLOADS", "6")
    monkeypatch.setenv("UPLOAD_QUEUE_WAIT_S", "2.5")
    s = Settings.from_env()
    assert (s.max_pending_uploads, s.upload_queue_wait_s) == (6, 2.5)
    for bad in ({"max_pending_uploads": 0}, {"max_concurrent_uploads": 3, "max_pending_uploads": 2}, {"upload_queue_wait_s": -1}):
        with pytest.raises(RuntimeError):
            dataclasses.replace(s, gcs_bucket="b", **bad).check()
    dataclasses.replace(s, gcs_bucket="b", max_concurrent_uploads=2, max_pending_uploads=2, upload_queue_wait_s=0).check()


def test_gemini_thinking_setting(monkeypatch):
    monkeypatch.delenv("GEMINI_THINKING", raising=False)
    assert Settings.from_env().gemini_thinking == "low"
    monkeypatch.setenv("GEMINI_THINKING", " Default ")
    s = Settings.from_env()
    assert s.gemini_thinking == "default"
    for level in ("default", "minimal", "low", "medium", "high"):
        dataclasses.replace(s, gcs_bucket="b", gemini_thinking=level).check()
    with pytest.raises(RuntimeError, match="GEMINI_THINKING"):
        dataclasses.replace(s, gcs_bucket="b", gemini_thinking="max").check()


# ---------- analytics and preview ----------
def test_analytics_endpoint(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/analytics"
    r = client.get(url)
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {
        "version", "generated_at", "narrative", "filtered", "applied_filters", "skipped_filters", "base", "date_column",
        "insights", "trends", "drivers", "breakdowns", "gaps", "correlations", "outliers",
    }
    assert body["narrative"] == "rules" and body["base"]["table"] == "orders"
    north = json.dumps([{"column": "customers.region", "op": "in", "value": ["North"]}])
    filtered = client.get(url, params={"filters": north}).json()
    assert filtered["filtered"] is True and filtered["base"]["rows"] < body["base"]["rows"]
    assert client.get(url, params={"filters": "not json"}).status_code == 400
    assert client.get(url, params={"filters": json.dumps([{"column": "x"}])}).status_code == 400
    assert client.get(f"/api/datasets/{'x' * 22}/analytics").status_code == 404
    assert client.get("/api/datasets/bad/analytics").status_code == 404


def test_analytics_busy_is_503_and_timeout_is_504(make_client, monkeypatch):
    from backend.datasets import insights
    from backend.datasets.db import QueryBusy

    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/analytics"

    def busy(*args, **kwargs):
        raise QueryBusy("busy")

    def slow(*args, **kwargs):
        raise QueryTimeout("slow")

    def invalid(*args, **kwargs):
        raise QueryError("bad")

    monkeypatch.setattr(insights, "run_query", busy)
    assert client.get(url).status_code == 503
    monkeypatch.setattr(insights, "run_query", slow)
    assert client.get(url).status_code == 504
    monkeypatch.setattr(insights, "run_query", invalid)
    assert client.get(url).status_code == 400


def test_preview_timeout_is_504_and_a_query_error_is_400(make_client, monkeypatch):
    from backend.datasets import service as service_module

    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/preview"

    def slow(*args, **kwargs):
        raise QueryTimeout("slow")

    def invalid(*args, **kwargs):
        raise QueryError("bad")

    monkeypatch.setattr(service_module, "run_query", slow)
    assert client.get(url, params={"table": "orders"}).status_code == 504
    monkeypatch.setattr(service_module, "run_query", invalid)
    assert client.get(url, params={"table": "orders"}).status_code == 400


def test_preview_endpoint(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    url = f"/api/datasets/{meta['id']}/preview"
    r = client.get(url, params={"table": "products", "limit": 3})
    assert r.status_code == 200, r.text
    assert r.json()["columns"][0] == "product_id" and len(r.json()["rows"]) == 3
    assert len(client.get(url, params={"table": "orders"}).json()["rows"]) == 50
    assert client.get(url, params={"table": "nope"}).status_code == 404
    assert client.get(url).status_code == 422
    assert client.get(url, params={"table": "orders", "limit": 0}).status_code == 422
    assert client.get(url, params={"table": "orders", "limit": 101}).status_code == 422
    assert client.get(f"/api/datasets/{'x' * 22}/preview", params={"table": "orders"}).status_code == 404


def test_explore_query_with_a_label_as_output_name(make_client):
    client = make_client()
    meta = _upload(client, retail_workbook()).json()
    explore = meta["explore"]
    body = {"query": {"base": explore["base"], "measures": [{"agg": "sum", "column": "orders.total_amount", "as": "Total Amount"}], "group_by": [{"column": "customers.region"}], "limit": 10}}
    r = client.post(f"/api/datasets/{meta['id']}/query", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["columns"] == ["region", "Total_Amount"]
