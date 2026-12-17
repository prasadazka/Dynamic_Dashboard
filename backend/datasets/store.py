"""Where datasets live: Cloud Storage in production, a local folder in development.

Layout per dataset (never changed after upload):
    datasets/{id}/originals/<file>   the uploaded files
    datasets/{id}/data.duckdb        every table
    datasets/{id}/meta.json          profile, plan, computed dashboard, ...
    datasets/{id}/analytics-v{N}-{ai|rules}.json  the Analytics tab for ANALYTICS_VERSION N, worded by the AI
                                     or by rules, written once on first view (write_json; create-only, so a
                                     new version or narrative mode gets a new name)

Every instance keeps recently used datasets on local disk (LRU: 20 datasets or CACHE_MAX_MB).
"""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import shutil
import tempfile
import threading
import uuid
from collections import OrderedDict
from pathlib import Path, PurePath
from typing import Any, Optional, Protocol

log = logging.getLogger(__name__)
_ID_RE = re.compile(r"[A-Za-z0-9_-]{22}")
_DOWNLOAD_PREFIX = ".dl-"  # cache_dir/.dl-<uuid>: a download or upload being assembled
_TRASH_PREFIX = ".trash-"  # cache_dir/.trash-<uuid>: an evicted dataset waiting to be deleted
# Results computed after upload, saved with read_json/write_json: the only names allowed.
JSON_FILE_RE = re.compile(r"analytics-v[1-9][0-9]{0,5}-(?:ai|rules)\.json", re.ASCII)  # analytics-v{ANALYTICS_VERSION}-{narrative}.json


class DatasetNotFound(Exception):
    pass


def new_dataset_id() -> str:
    return secrets.token_urlsafe(16)  # 128 random bits -> 22 URL-safe characters


def valid_id(dataset_id: str) -> bool:
    return bool(_ID_RE.fullmatch(dataset_id or ""))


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

    # Dataset keys are new random ids, written once. if_generation_match=0 ("only if it doesn't
    # exist yet") makes the client's retries safe; a retry that finds the object already there
    # means an earlier attempt landed, which is success.
    def upload(self, key: str, source: Path) -> None:
        self._create(lambda blob: blob.upload_from_filename(str(source), if_generation_match=0), key)

    def upload_bytes(self, key: str, data: bytes) -> None:
        self._create(lambda blob: blob.upload_from_string(data, if_generation_match=0), key)

    def _create(self, write, key: str) -> None:
        from google.api_core.exceptions import PreconditionFailed

        try:
            write(self.bucket.blob(key))
        except PreconditionFailed:
            log.info("%s already exists (an earlier attempt of this upload landed)", key)

    def download(self, key: str, dest: Path) -> None:
        from google.api_core.exceptions import NotFound

        try:
            self.bucket.blob(key).download_to_filename(str(dest))
        except NotFound as e:
            dest.unlink(missing_ok=True)
            raise DatasetNotFound(key) from e
        except BaseException:
            dest.unlink(missing_ok=True)  # no partial file left behind on a transient error
            raise


def _safe_filename(name: str) -> str:
    base = PurePath(name.replace("\\", "/")).name
    safe = re.sub(r"[^A-Za-z0-9._ -]", "_", base)[:120]
    return safe if safe.strip(". ") else "file"  # "", ".", ".." are not file names


def _unique_names(names: list[str]) -> list[str]:
    """Safe names, with -1, -2, ... before the extension so no two collide (case-insensitively)."""
    used: set[str] = set()
    out = []
    for name in names:
        safe = _safe_filename(name)
        stem, ext = os.path.splitext(safe)
        candidate, n = safe, 0
        while candidate.lower() in used:
            n += 1
            candidate = f"{stem}-{n}{ext}"
        used.add(candidate.lower())
        out.append(candidate)
    return out


def _rmtree(path: Path) -> None:
    shutil.rmtree(path, ignore_errors=True)


class _Fetch:
    """Per-dataset download lock, removed once no thread holds or waits on it."""

    __slots__ = ("lock", "users")

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.users = 0


class DatasetStore:
    def __init__(self, backend: Backend, cache_dir: Path, *, max_datasets: int = 20, max_bytes: int = 1 << 30):
        self.backend = backend
        self.cache_dir = Path(cache_dir)
        self._check_cache_dir()
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._clear_cache_dir()
        self.max_datasets = max_datasets
        self.max_bytes = max_bytes
        self._lru: OrderedDict[str, int] = OrderedDict()  # id -> bytes on disk
        self._meta: dict[str, dict] = {}
        self._dirs: dict[str, Path] = {}  # id -> local folder (usually cache_dir/id)
        self._lock = threading.Lock()
        self._fetching: dict[str, _Fetch] = {}

    def _check_cache_dir(self) -> None:
        """Refuse a cache dir that is, or holds, the local backend's datasets: clearing it would delete them."""
        root = getattr(self.backend, "root", None)
        if root is None:
            return
        cache, root = self.cache_dir.resolve(), Path(root).resolve()
        data = root / "datasets"
        if cache == root or cache == data or data in cache.parents:
            raise ValueError(f"cache_dir {cache} must not be the data dir {root} or inside {data}")

    def _clear_cache_dir(self) -> None:
        """Folders left by an earlier process are not tracked by this one: delete them.

        Only the cache's own folders (dataset ids, downloads, trash) are removed, never other files.
        """
        for p in self.cache_dir.iterdir():
            if p.is_dir() and (valid_id(p.name) or p.name.startswith((_DOWNLOAD_PREFIX, _TRASH_PREFIX))):
                _rmtree(p)

    @staticmethod
    def _key(dataset_id: str, name: str) -> str:
        return f"datasets/{dataset_id}/{name}"

    def save(self, dataset_id: str, originals: list[tuple[str, bytes]], db_file: Path, meta: dict[str, Any]) -> None:
        names = _unique_names([name for name, _ in originals])
        for name, (_, data) in zip(names, originals):
            self.backend.upload_bytes(self._key(dataset_id, f"originals/{name}"), data)
        self.backend.upload(self._key(dataset_id, "data.duckdb"), db_file)
        # meta.json goes last: a dataset exists only once its meta is written
        self.backend.upload_bytes(self._key(dataset_id, "meta.json"), json.dumps(meta).encode())
        staging = self._staging_dir()
        try:
            shutil.copyfile(db_file, staging / "data.duckdb")
            (staging / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
            local = self._install(dataset_id, staging)
        except BaseException:
            _rmtree(staging)
            raise
        self._remember(dataset_id, meta, local)

    def meta(self, dataset_id: str) -> dict[str, Any]:
        return self._ensure_local(dataset_id)[0]

    # ---------- results computed after upload (analytics-v{N}-{ai|rules}.json) ----------
    @staticmethod
    def _check_json_name(name: str) -> None:
        if not isinstance(name, str) or not JSON_FILE_RE.fullmatch(name):
            raise ValueError(f"'{name}' is not a stored JSON file.")

    def read_json(self, dataset_id: str, name: str) -> Optional[dict[str, Any]]:
        """A JSON file saved with write_json, or None if there is none. Cached next to the dataset."""
        self._check_json_name(name)
        local = self._ensure_local(dataset_id)[1]
        try:
            return json.loads((local / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):  # not cached yet (or the folder was just evicted): ask the backend
            pass
        staging = self._staging_dir()
        try:
            part = staging / name
            try:
                self.backend.download(self._key(dataset_id, name), part)
            except DatasetNotFound:
                return None
            data = part.read_bytes()
            obj = json.loads(data)
            self._cache_file(local, name, data)
            return obj
        finally:
            _rmtree(staging)

    def write_json(self, dataset_id: str, name: str, obj: dict[str, Any]) -> None:
        """Save a JSON file with the dataset. On Cloud Storage this only creates it (a 412, already
        written by another request or instance, counts as success), like every other upload."""
        self._check_json_name(name)
        local = self._ensure_local(dataset_id)[1]
        data = json.dumps(obj).encode()
        self.backend.upload_bytes(self._key(dataset_id, name), data)
        self._cache_file(local, name, data)

    @staticmethod
    def _cache_file(folder: Path, name: str, data: bytes) -> None:
        """Best effort: the folder may have been evicted meanwhile; the backend still has the file."""
        try:
            fd, part = tempfile.mkstemp(dir=folder, suffix=".part")
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.replace(part, folder / name)
        except OSError as e:
            log.info("Could not cache %s in %s: %s", name, folder, e)

    def db_path(self, dataset_id: str) -> Path:
        return self._ensure_local(dataset_id)[1] / "data.duckdb"

    # ---------- cache ----------
    def _ensure_local(self, dataset_id: str) -> tuple[dict[str, Any], Path]:
        """(meta, local folder) of a cached dataset, downloading it first if needed."""
        if not valid_id(dataset_id):
            raise DatasetNotFound(dataset_id)
        with self._lock:
            if dataset_id in self._lru:
                self._lru.move_to_end(dataset_id)
                return self._meta[dataset_id], self._dirs[dataset_id]
            fetch = self._fetching.get(dataset_id)
            if fetch is None:
                fetch = self._fetching[dataset_id] = _Fetch()
            fetch.users += 1
        try:
            with fetch.lock:  # one download per dataset, even with concurrent requests
                with self._lock:
                    if dataset_id in self._lru:
                        self._lru.move_to_end(dataset_id)
                        return self._meta[dataset_id], self._dirs[dataset_id]
                return self._download(dataset_id)
        finally:
            with self._lock:
                fetch.users -= 1
                if fetch.users == 0:
                    del self._fetching[dataset_id]

    def _staging_dir(self) -> Path:
        path = self.cache_dir / f"{_DOWNLOAD_PREFIX}{uuid.uuid4().hex}"
        path.mkdir()
        return path

    def _download(self, dataset_id: str) -> tuple[dict[str, Any], Path]:
        staging = self._staging_dir()
        try:
            for name in ("meta.json", "data.duckdb"):
                fd, part = tempfile.mkstemp(dir=staging, suffix=".part")
                os.close(fd)
                self.backend.download(self._key(dataset_id, name), Path(part))
                os.replace(part, staging / name)
            meta = json.loads((staging / "meta.json").read_text(encoding="utf-8"))
            local = self._install(dataset_id, staging)
        except BaseException:
            _rmtree(staging)  # never leave partial downloads behind
            raise
        self._remember(dataset_id, meta, local)
        return meta, local

    def _install(self, dataset_id: str, staging: Path) -> Path:
        """Move a complete staging folder to cache_dir/id and return where the dataset now lives."""
        target = self.cache_dir / dataset_id
        trash = None
        with self._lock:  # renames only; serialized with eviction in _remember
            if target.exists():
                # Left over from an eviction that could not move it (Windows, file still open).
                trash = self._trash_path()
                try:
                    os.replace(target, trash)
                except OSError:
                    return staging  # still in use: serve this copy from its staging folder instead
            try:
                os.replace(staging, target)
                local = target
            except OSError:
                local = staging
        if trash is not None:
            _rmtree(trash)
        return local

    def _trash_path(self) -> Path:
        return self.cache_dir / f"{_TRASH_PREFIX}{uuid.uuid4().hex}"

    def _remember(self, dataset_id: str, meta: dict, local: Path) -> None:
        size = sum(f.stat().st_size for f in local.iterdir() if f.is_file())
        trash: list[Path] = []
        with self._lock:
            self._lru[dataset_id] = size
            self._lru.move_to_end(dataset_id)
            self._meta[dataset_id] = meta
            self._dirs[dataset_id] = local
            while len(self._lru) > 1 and (len(self._lru) > self.max_datasets or sum(self._lru.values()) > self.max_bytes):
                old, _ = self._lru.popitem(last=False)
                self._meta.pop(old, None)
                old_dir = self._dirs.pop(old)
                # Rename under the lock so a re-download of `old` never meets a half-deleted folder.
                dest = self._trash_path()
                try:
                    os.replace(old_dir, dest)
                    trash.append(dest)
                except OSError:
                    # Windows: a request still has a file open. Delete what we can now, under the
                    # lock so it cannot hit a re-download; _install moves the rest aside later.
                    _rmtree(old_dir)
        for path in trash:
            _rmtree(path)

    def cached_ids(self) -> list[str]:
        with self._lock:
            return list(self._lru)


def make_store(bucket: Optional[str], data_dir: Path, cache_dir: Path, cache_max_mb: int = 512) -> DatasetStore:
    backend: Backend = GcsBackend(bucket) if bucket else LocalBackend(data_dir)
    return DatasetStore(backend, cache_dir, max_bytes=cache_max_mb * 1024 * 1024)
