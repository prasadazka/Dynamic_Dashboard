import pytest

from backend.datasets.ratelimit import RateLimiter
from backend.datasets.store import DatasetNotFound, DatasetStore, LocalBackend, new_dataset_id, valid_id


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
