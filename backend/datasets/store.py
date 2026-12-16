"""Where datasets live: Cloud Storage in production, a local folder in development.

Layout per dataset (never changed after upload):
    datasets/{id}/originals/<file>   the uploaded files
    datasets/{id}/data.duckdb        every table
    datasets/{id}/meta.json          profile, plan, computed dashboard, ...

Every instance keeps recently used datasets on local disk (LRU: 20 datasets or CACHE_MAX_MB).
"""
from __future__ import annotations

import json
import logging
import re
import secrets
import shutil
import threading
from collections import OrderedDict
from pathlib import Path, PurePath
from typing import Any, Optional, Protocol

log = logging.getLogger(__name__)
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{22}$")


class DatasetNotFound(Exception):
    pass


def new_dataset_id() -> str:
    return secrets.token_urlsafe(16)  # 128 random bits -> 22 URL-safe characters


def valid_id(dataset_id: str) -> bool:
    return bool(_ID_RE.match(dataset_id or ""))


class Backend(Protocol):
    def upload(self, key: str, source: Path) -> None: ...
    def upload_bytes(self, key: str, data: bytes) -> None: ...
    def download(self, key: str, dest: Path) -> None: ...  # raises DatasetNotFound


class LocalBackend:
    def __init__(self, root: Path):
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        return self.root / key

    def upload(self, key: str, source: Path) -> None:
        self._path(key).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, self._path(key))

    def upload_bytes(self, key: str, data: bytes) -> None:
        self._path(key).parent.mkdir(parents=True, exist_ok=True)
        self._path(key).write_bytes(data)

    def download(self, key: str, dest: Path) -> None:
        if not self._path(key).is_file():
            raise DatasetNotFound(key)
        shutil.copyfile(self._path(key), dest)


class GcsBackend:
    def __init__(self, bucket: str):
        from google.cloud import storage  # imported here so local dev doesn't need credentials

        self.bucket = storage.Client().bucket(bucket)

    def upload(self, key: str, source: Path) -> None:
        self.bucket.blob(key).upload_from_filename(str(source))

    def upload_bytes(self, key: str, data: bytes) -> None:
        self.bucket.blob(key).upload_from_string(data)

    def download(self, key: str, dest: Path) -> None:
        from google.api_core.exceptions import NotFound

        try:
            self.bucket.blob(key).download_to_filename(str(dest))
        except NotFound as e:
            dest.unlink(missing_ok=True)
            raise DatasetNotFound(key) from e


def _safe_filename(name: str) -> str:
    base = PurePath(name.replace("\\", "/")).name
    return re.sub(r"[^A-Za-z0-9._ -]", "_", base)[:120] or "file"


class DatasetStore:
    def __init__(self, backend: Backend, cache_dir: Path, *, max_datasets: int = 20, max_bytes: int = 1 << 30):
        self.backend = backend
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.max_datasets = max_datasets
        self.max_bytes = max_bytes
        self._lru: OrderedDict[str, int] = OrderedDict()  # id -> bytes on disk
        self._meta: dict[str, dict] = {}
        self._lock = threading.Lock()
        self._fetching: dict[str, threading.Lock] = {}

    @staticmethod
    def _key(dataset_id: str, name: str) -> str:
        return f"datasets/{dataset_id}/{name}"

    def save(self, dataset_id: str, originals: list[tuple[str, bytes]], db_file: Path, meta: dict[str, Any]) -> None:
        for name, data in originals:
            self.backend.upload_bytes(self._key(dataset_id, f"originals/{_safe_filename(name)}"), data)
        self.backend.upload(self._key(dataset_id, "data.duckdb"), db_file)
        # meta.json goes last: a dataset exists only once its meta is written
        self.backend.upload_bytes(self._key(dataset_id, "meta.json"), json.dumps(meta).encode())
        local = self.cache_dir / dataset_id
        local.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(db_file, local / "data.duckdb")
        (local / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
        self._remember(dataset_id, meta)

    def meta(self, dataset_id: str) -> dict[str, Any]:
        self._ensure_local(dataset_id)
        return self._meta[dataset_id]

    def db_path(self, dataset_id: str) -> Path:
        self._ensure_local(dataset_id)
        return self.cache_dir / dataset_id / "data.duckdb"

    # ---------- cache ----------
    def _ensure_local(self, dataset_id: str) -> None:
        if not valid_id(dataset_id):
            raise DatasetNotFound(dataset_id)
        with self._lock:
            if dataset_id in self._lru:
                self._lru.move_to_end(dataset_id)
                return
            fetch_lock = self._fetching.setdefault(dataset_id, threading.Lock())
        try:
            with fetch_lock:  # one download per dataset, even with concurrent requests
                with self._lock:
                    if dataset_id in self._lru:
                        return
                self._download(dataset_id)
        finally:
            with self._lock:
                self._fetching.pop(dataset_id, None)

    def _download(self, dataset_id: str) -> None:
        local = self.cache_dir / dataset_id
        local.mkdir(parents=True, exist_ok=True)
        try:
            self.backend.download(self._key(dataset_id, "meta.json"), local / "meta.json.part")
            self.backend.download(self._key(dataset_id, "data.duckdb"), local / "data.duckdb.part")
        except DatasetNotFound:
            shutil.rmtree(local, ignore_errors=True)
            raise
        (local / "data.duckdb.part").replace(local / "data.duckdb")
        (local / "meta.json.part").replace(local / "meta.json")
        meta = json.loads((local / "meta.json").read_text(encoding="utf-8"))
        self._remember(dataset_id, meta)

    def _remember(self, dataset_id: str, meta: dict) -> None:
        size = sum(f.stat().st_size for f in (self.cache_dir / dataset_id).iterdir() if f.is_file())
        with self._lock:
            self._lru[dataset_id] = size
            self._lru.move_to_end(dataset_id)
            self._meta[dataset_id] = meta
            evict = []
            while len(self._lru) > 1 and (len(self._lru) > self.max_datasets or sum(self._lru.values()) > self.max_bytes):
                old, _ = self._lru.popitem(last=False)
                self._meta.pop(old, None)
                evict.append(old)
        for old in evict:
            # A request may still have the file open (Windows); it is re-downloaded if needed.
            shutil.rmtree(self.cache_dir / old, ignore_errors=True)

    def cached_ids(self) -> list[str]:
        with self._lock:
            return list(self._lru)


def make_store(bucket: Optional[str], data_dir: Path, cache_dir: Path, cache_max_mb: int = 512) -> DatasetStore:
    backend: Backend = GcsBackend(bucket) if bucket else LocalBackend(data_dir)
    return DatasetStore(backend, cache_dir, max_bytes=cache_max_mb * 1024 * 1024)
