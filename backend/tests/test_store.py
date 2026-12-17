import threading
import time

import pytest

from backend.datasets.ratelimit import RateLimiter
from backend.datasets.store import (
    DatasetNotFound,
    DatasetStore,
    GcsBackend,
    LocalBackend,
    _safe_filename,
    new_dataset_id,
    valid_id,
)


def _db(tmp_path, name="x.duckdb", size=10):
    p = tmp_path / name
    p.write_bytes(b"d" * size)
    return p


def test_new_ids_are_random_and_valid():
    ids = {new_dataset_id() for _ in range(100)}
    assert len(ids) == 100
    assert all(valid_id(i) for i in ids)
    assert not valid_id("../../etc/passwd") and not valid_id("short")


def test_save_then_read_from_a_fresh_instance(tmp_path):
    backend = LocalBackend(tmp_path / "bucket")
    a = DatasetStore(backend, tmp_path / "cache_a")
    dataset_id = new_dataset_id()
    a.save(dataset_id, [("../evil name?.csv", b"a,b\n1,2\n")], _db(tmp_path), {"id": dataset_id, "title": "T"})

    assert (tmp_path / "bucket" / "datasets" / dataset_id / "originals" / "evil name_.csv").read_bytes() == b"a,b\n1,2\n"
    b = DatasetStore(backend, tmp_path / "cache_b")  # another Cloud Run instance
    assert b.meta(dataset_id)["title"] == "T"
    assert b.db_path(dataset_id).read_bytes() == b"d" * 10


def test_missing_and_malformed_ids(tmp_path):
    store = DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache")
    with pytest.raises(DatasetNotFound):
        store.meta(new_dataset_id())
    with pytest.raises(DatasetNotFound):
        store.meta("../secrets")
    assert list((tmp_path / "cache").iterdir()) == []


def test_lru_evicts_by_count_and_size(tmp_path):
    backend = LocalBackend(tmp_path / "bucket")
    store = DatasetStore(backend, tmp_path / "cache", max_datasets=2, max_bytes=10_000)
    ids = [new_dataset_id() for _ in range(3)]
    for i in ids:
        store.save(i, [], _db(tmp_path), {"id": i})
    assert store.cached_ids() == ids[1:]
    assert not (tmp_path / "cache" / ids[0]).exists()
    assert store.meta(ids[0])["id"] == ids[0]  # re-downloaded on demand
    assert store.cached_ids() == [ids[2], ids[0]]

    small = DatasetStore(backend, tmp_path / "cache2", max_datasets=10, max_bytes=80)
    for i in ids:
        small.meta(i)
    assert len(small.cached_ids()) < 3


def test_rate_limiter_per_key_global_and_window():
    now = [0.0]
    rl = RateLimiter(per_key=2, global_limit=3, window_s=60, clock=lambda: now[0])
    assert rl.allow("a") and rl.allow("a")
    assert not rl.allow("a")
    assert rl.allow("b")
    assert not rl.allow("c")  # global cap
    now[0] = 61
    assert rl.allow("a") and rl.allow("c")


# ---------- concurrency, failures, cleanup ----------
class Counting:
    """Wraps a backend; counts downloads, tracks concurrency, can fail or sleep."""

    def __init__(self, inner, *, sleep=0.0, fail_first=0, exc=RuntimeError):
        self.inner = inner
        self.sleep = sleep
        self.fail_first = fail_first
        self.exc = exc
        self.calls = 0
        self.active = 0
        self.max_active = 0
        self.lock = threading.Lock()

    def upload(self, key, source):
        self.inner.upload(key, source)

    def upload_bytes(self, key, data):
        self.inner.upload_bytes(key, data)

    def download(self, key, dest):
        with self.lock:
            self.calls += 1
            n = self.calls
            self.active += 1
            self.max_active = max(self.max_active, self.active)
        try:
            dest.write_bytes(b"partial")  # like download_to_filename: the file exists before bytes arrive
            time.sleep(self.sleep)
            if n <= self.fail_first:
                raise self.exc("503")
            self.inner.download(key, dest)
        finally:
            with self.lock:
                self.active -= 1


def _seed(tmp_path, n=1, size=10):
    backend = LocalBackend(tmp_path / "bucket")
    seed = DatasetStore(backend, tmp_path / "seed")
    ids = [new_dataset_id() for _ in range(n)]
    for i in ids:
        seed.save(i, [], _db(tmp_path, size=size), {"id": i})
    return backend, ids


def _run_threads(n, fn):
    errors = []

    def wrapped(k):
        try:
            fn(k)
        except Exception as e:  # reported through the returned list
            errors.append(repr(e))

    threads = [threading.Thread(target=wrapped, args=(k,)) for k in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return errors


def test_valid_id_rejects_trailing_newline():
    assert valid_id("A" * 22)
    assert not valid_id("A" * 22 + "\n")
    assert not valid_id("A" * 21 + "\n")


def test_safe_filename_dot_names_and_duplicates(tmp_path):
    for name in ["", ".", "..", "a/..", "...", " . "]:
        assert _safe_filename(name) == "file", name
    backend = LocalBackend(tmp_path / "bucket")
    store = DatasetStore(backend, tmp_path / "cache")
    dataset_id = new_dataset_id()
    originals = [("a.csv", b"1"), ("x/a.csv", b"2"), ("a?.csv", b"3"), ("a.csv", b"4"), ("..", b"5"), (".", b"6")]
    store.save(dataset_id, originals, _db(tmp_path), {"id": dataset_id})
    folder = tmp_path / "bucket" / "datasets" / dataset_id / "originals"
    got = {p.name: p.read_bytes() for p in folder.iterdir()}
    assert got == {"a.csv": b"1", "a-1.csv": b"2", "a_.csv": b"3", "a-2.csv": b"4", "file": b"5", "file-1": b"6"}


def test_concurrent_cold_reads_download_once(tmp_path):
    inner, (dataset_id,) = _seed(tmp_path)
    backend = Counting(inner, sleep=0.05)
    store = DatasetStore(backend, tmp_path / "cache")
    barrier = threading.Barrier(16)

    def read(_):
        barrier.wait()
        assert store.meta(dataset_id)["id"] == dataset_id
        assert store.db_path(dataset_id).read_bytes() == b"d" * 10

    assert _run_threads(16, read) == []
    assert backend.calls == 2  # meta.json + data.duckdb, once
    assert backend.max_active == 1
    assert store._fetching == {}


def test_waiters_do_not_start_a_second_download_after_a_failure(tmp_path):
    inner, (dataset_id,) = _seed(tmp_path)
    backend = Counting(inner, sleep=0.2, fail_first=1)
    store = DatasetStore(backend, tmp_path / "cache")
    errors = []

    def read():
        try:
            store.meta(dataset_id)
        except Exception as e:
            errors.append(type(e).__name__)

    a = threading.Thread(target=read)
    a.start()
    time.sleep(0.05)
    b = threading.Thread(target=read)  # waits on A's fetch lock
    b.start()
    time.sleep(0.25)  # A failed; B is now downloading
    c = threading.Thread(target=read)  # must wait for B, not start its own download
    c.start()
    for t in (a, b, c):
        t.join()
    assert errors == ["RuntimeError"]
    assert backend.max_active == 1
    assert store._fetching == {}


def test_transient_error_leaves_nothing_on_disk_and_retry_works(tmp_path):
    inner, (dataset_id,) = _seed(tmp_path)
    backend = Counting(inner, fail_first=1)
    store = DatasetStore(backend, tmp_path / "cache")
    with pytest.raises(RuntimeError):
        store.meta(dataset_id)
    assert list((tmp_path / "cache").iterdir()) == []
    assert store.cached_ids() == [] and store._fetching == {}
    assert store.meta(dataset_id)["id"] == dataset_id
    assert store.db_path(dataset_id).read_bytes() == b"d" * 10
    assert [p.name for p in (tmp_path / "cache").iterdir()] == [dataset_id]


def test_eviction_between_ensure_local_and_meta_read(tmp_path):
    backend = LocalBackend(tmp_path / "bucket")
    store = DatasetStore(backend, tmp_path / "cache", max_datasets=1)
    x, y = new_dataset_id(), new_dataset_id()
    store.save(x, [], _db(tmp_path), {"id": x})
    original = store._ensure_local

    def ensure_then_evict(i):
        result = original(i)
        if i == x:
            store.save(y, [], _db(tmp_path), {"id": y})  # another request evicts x right here
        return result

    store._ensure_local = ensure_then_evict
    assert store.meta(x)["id"] == x


def test_eviction_under_concurrent_reads(tmp_path):
    inner, ids = _seed(tmp_path, n=4)
    store = DatasetStore(inner, tmp_path / "cache", max_datasets=2)

    def read(k):
        for r in range(30):
            i = ids[(k + r) % len(ids)]
            assert store.meta(i)["id"] == i

    assert _run_threads(8, read) == []
    assert store._fetching == {}
    on_disk = sorted(p.name for p in (tmp_path / "cache").iterdir())
    assert on_disk == sorted(store.cached_ids())  # no trash, temp or orphaned folders left


def test_evicting_a_dataset_whose_file_is_open(tmp_path):
    # Windows cannot rename or delete a folder holding an open file; a later read must still work.
    backend = LocalBackend(tmp_path / "bucket")
    store = DatasetStore(backend, tmp_path / "cache", max_datasets=1)
    x, y = new_dataset_id(), new_dataset_id()
    store.save(x, [], _db(tmp_path, size=10), {"id": x})
    with open(store.db_path(x), "rb") as held:  # like a chat request's DuckDB connection
        store.save(y, [], _db(tmp_path, "y.duckdb", size=20), {"id": y})  # evicts x
        assert store.cached_ids() == [y]
        assert store.meta(x)["id"] == x  # re-downloaded while the old file is still open
        assert store.db_path(x).read_bytes() == b"d" * 10
        assert held.read() == b"d" * 10
    assert store.meta(y)["id"] == y
    assert store.db_path(y).read_bytes() == b"d" * 20
    assert store.meta(x)["id"] == x
    assert store.db_path(x).read_bytes() == b"d" * 10


class _FakeBlob:
    def __init__(self, exc):
        self.exc = exc

    def download_to_filename(self, filename):
        with open(filename, "wb") as f:
            f.write(b"partial")
        raise self.exc


class _FakeBucket:
    def __init__(self, exc):
        self.exc = exc

    def blob(self, key):
        return _FakeBlob(self.exc)


def _gcs(exc):
    backend = GcsBackend.__new__(GcsBackend)  # skip the real client
    backend.bucket = _FakeBucket(exc)
    return backend


def test_gcs_backend_maps_not_found_and_cleans_partial_files(tmp_path):
    from google.api_core.exceptions import NotFound, ServiceUnavailable

    dest = tmp_path / "meta.json.part"
    with pytest.raises(DatasetNotFound):
        _gcs(NotFound("gone")).download("datasets/x/meta.json", dest)
    assert not dest.exists()
    with pytest.raises(ServiceUnavailable):
        _gcs(ServiceUnavailable("busy")).download("datasets/x/meta.json", dest)
    assert not dest.exists()


def test_gcs_transient_error_through_the_store(tmp_path):
    from google.api_core.exceptions import ServiceUnavailable

    store = DatasetStore(_gcs(ServiceUnavailable("busy")), tmp_path / "cache")
    with pytest.raises(ServiceUnavailable):
        store.meta(new_dataset_id())
    assert list((tmp_path / "cache").iterdir()) == []


def test_startup_clears_leftover_cache_folders(tmp_path):
    cache = tmp_path / "cache"
    stale = cache / new_dataset_id()
    stale.mkdir(parents=True)
    (stale / "data.duckdb").write_bytes(b"old")
    (cache / ".dl-abc").mkdir()
    (cache / ".trash-abc").mkdir()
    (cache / "notes.txt").write_text("not ours")
    store = DatasetStore(LocalBackend(tmp_path / "bucket"), cache)
    assert sorted(p.name for p in cache.iterdir()) == ["notes.txt"]
    assert store.cached_ids() == []


def test_cache_dir_must_not_hold_local_data(tmp_path):
    root = tmp_path / "local_data"
    LocalBackend(root).upload_bytes(f"datasets/{new_dataset_id()}/meta.json", b"{}")
    for bad in (root, root / "datasets"):
        with pytest.raises(ValueError):
            DatasetStore(LocalBackend(root), bad)
    assert len(list((root / "datasets").iterdir())) == 1  # nothing deleted
    DatasetStore(LocalBackend(root), root / "cache")  # the documented dev layout is fine


def test_rate_limiter_forgets_idle_visitors():
    now = [0.0]
    rl = RateLimiter(per_key=5, global_limit=10**9, window_s=60, clock=lambda: now[0])
    for k in range(100):
        assert rl.allow(f"ip{k}")
    now[0] = 61
    assert rl.allow("new")
    assert set(rl._keys) == {"new"}
    now[0] = 62
    for k in range(100):
        rl.allow(f"later{k}")
    now[0] = 90  # within a window of the last sweep: no sweep yet, limits still right
    assert rl.allow("new")
    assert len(rl._keys) == 101


class _RecordingBlob:
    def __init__(self, calls, exc=None):
        self.calls, self.exc = calls, exc

    def upload_from_string(self, data, **kwargs):
        self.calls.append(("string", kwargs))
        if self.exc:
            raise self.exc

    def upload_from_filename(self, filename, **kwargs):
        self.calls.append(("file", kwargs))
        if self.exc:
            raise self.exc


def test_gcs_uploads_only_create_new_objects_so_retries_are_safe(tmp_path):
    from google.api_core.exceptions import PreconditionFailed, ServiceUnavailable

    calls = []
    backend = GcsBackend.__new__(GcsBackend)
    backend.bucket = type("B", (), {"blob": lambda self, key: _RecordingBlob(calls)})()
    src = tmp_path / "f"
    src.write_bytes(b"x")
    backend.upload_bytes("datasets/x/meta.json", b"{}")
    backend.upload("datasets/x/data.duckdb", src)
    assert [kw["if_generation_match"] for _, kw in calls] == [0, 0]
    # A retry whose first attempt already landed: the object is ours, so that's success.
    backend.bucket = type("B", (), {"blob": lambda self, key: _RecordingBlob(calls, PreconditionFailed("exists"))})()
    backend.upload_bytes("datasets/x/meta.json", b"{}")
    backend.upload("datasets/x/data.duckdb", src)
    backend.bucket = type("B", (), {"blob": lambda self, key: _RecordingBlob(calls, ServiceUnavailable("down"))})()
    with pytest.raises(ServiceUnavailable):
        backend.upload_bytes("datasets/x/meta.json", b"{}")


def test_json_round_trip_is_cached_and_shared_through_the_backend(tmp_path):
    backend = LocalBackend(tmp_path / "bucket")
    a = DatasetStore(backend, tmp_path / "cache_a")
    dataset_id = new_dataset_id()
    a.save(dataset_id, [("f.csv", b"a\n1\n")], _db(tmp_path), {"id": dataset_id})
    assert a.read_json(dataset_id, "analytics-v1-ai.json") is None
    a.write_json(dataset_id, "analytics-v1-ai.json", {"version": 1, "x": [1, 2]})
    assert a.read_json(dataset_id, "analytics-v1-ai.json") == {"version": 1, "x": [1, 2]}
    assert (tmp_path / "bucket" / "datasets" / dataset_id / "analytics-v1-ai.json").is_file()
    assert (tmp_path / "cache_a" / dataset_id / "analytics-v1-ai.json").is_file()  # cached with the dataset

    b = DatasetStore(backend, tmp_path / "cache_b")  # another instance: fetched from the backend once
    assert b.read_json(dataset_id, "analytics-v1-ai.json") == {"version": 1, "x": [1, 2]}
    assert (tmp_path / "cache_b" / dataset_id / "analytics-v1-ai.json").is_file()
    assert not any(p.name.startswith(".dl-") for p in (tmp_path / "cache_b").iterdir())


def test_json_files_are_limited_to_known_names(tmp_path):
    store = DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache")
    dataset_id = new_dataset_id()
    store.save(dataset_id, [("f.csv", b"a\n1\n")], _db(tmp_path), {"id": dataset_id})
    bad_names = (
        "meta.json", "../x.json", "data.duckdb", "analytics.json", "analytics-v.json", "analytics-v1.json.part",
        "analytics-v01.json", "analytics-v-1.json", "analytics-v1a.json", "analytics-v1.jsonx", "xanalytics-v1.json",
        "analytics-v1.json/../meta.json", "analytics-v1.json\n", "analytics-v\u0661.json", "analytics-v1234567.json",
        "analytics-v1.json", "analytics-v2.json", "analytics-v1-AI.json", "analytics-v1-gemini.json", "analytics-v1-ai.json.part",
        "analytics-v01-ai.json", "analytics-v1--ai.json", "analytics-v1-ai-rules.json", "analytics-v1-ai.json\n", "analytics-v1-.json",
    )
    for bad in bad_names:
        with pytest.raises(ValueError):
            store.write_json(dataset_id, bad, {})
        with pytest.raises(ValueError):
            store.read_json(dataset_id, bad)
    for good in ("analytics-v1-ai.json", "analytics-v2-rules.json", "analytics-v10-ai.json"):
        assert store.read_json(dataset_id, good) is None
    assert store.meta(dataset_id) == {"id": dataset_id}
    with pytest.raises(DatasetNotFound):
        store.read_json(new_dataset_id(), "analytics-v1-ai.json")


def test_gcs_json_write_is_create_only(tmp_path):
    from google.api_core.exceptions import PreconditionFailed

    calls = []
    backend = GcsBackend.__new__(GcsBackend)
    backend.bucket = type("B", (), {"blob": lambda self, key: _RecordingBlob(calls, PreconditionFailed("exists"))})()
    store = DatasetStore(LocalBackend(tmp_path / "bucket"), tmp_path / "cache")
    dataset_id = new_dataset_id()
    store.save(dataset_id, [("f.csv", b"a\n1\n")], _db(tmp_path), {"id": dataset_id})
    store.backend = backend  # the dataset is cached; writes now go to "Cloud Storage"
    store.write_json(dataset_id, "analytics-v1-ai.json", {"version": 1})  # a 412 counts as success
    assert calls == [("string", {"if_generation_match": 0})]
    assert store.read_json(dataset_id, "analytics-v1-ai.json") == {"version": 1}
