"""Settings, read once from the environment (and backend/.env in development)."""
from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _bool(name: str, default: bool) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def _list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


# Memory budget of one instance (Cloud Run: 2 GiB, /tmp in RAM), with the defaults below:
#   1 upload being processed (~640 MB near MAX_UPLOAD_MB, its DuckDB build capped at 512 MB)
# + 3 queries at once x 256 MB DuckDB memory limit (~768 MB at worst)
# + 256 MB dataset cache in /tmp + ~250 MB Python, pandas and the app  =  ~1.9 GB.
# Raise MAX_CONCURRENT_UPLOADS, MAX_CONCURRENT_QUERIES or CACHE_MAX_MB only with more memory.
@dataclass(frozen=True)
class Settings:
    gcs_bucket: str  # empty -> store datasets under data_dir (development)
    data_dir: Path
    cache_dir: Path
    cache_max_mb: int  # Cloud Run's /tmp is in memory: keep this well under the instance memory
    ai_enabled: bool
    gemini_models: list[str]  # preferred first; later ones are fallbacks
    gcp_project: Optional[str]  # None -> the Gemini client uses the Application Default Credentials' project
    vertex_location: str
    max_upload_mb: int
    max_sheets: int
    max_rows: int
    chat_per_ip_limit: int
    chat_global_limit: int
    upload_per_ip_limit: int  # uploads per visitor per hour
    upload_global_limit: int  # uploads per hour in all (per instance)
    log_level: str
    on_cloud_run: bool  # K_SERVICE is set: production checks apply and /docs is off
    trusted_proxy_hops: int  # proxies that append to X-Forwarded-For (Cloud Run: 1; behind an external load balancer: 2)
    max_concurrent_uploads: int  # each upload near the size limit needs ~640 MB while it is processed
    max_concurrent_queries: int  # DuckDB queries running at once; each may use up to 256 MB
    cors_origins: list[str]  # empty -> no CORS headers (the SPA is served from the same origin)

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            gcs_bucket=os.environ.get("GCS_BUCKET", ""),
            data_dir=Path(os.environ.get("DATA_DIR", BACKEND_DIR / "local_data")),
            cache_dir=Path(os.environ.get("CACHE_DIR", Path(tempfile.gettempdir()) / "savant-cache")),
            cache_max_mb=_int("CACHE_MAX_MB", 256),
            ai_enabled=_bool("AI_ENABLED", True),
            gemini_models=_list("GEMINI_MODELS", "gemini-4-argon,gemini-3.8-flash"),
            gcp_project=os.environ.get("GOOGLE_CLOUD_PROJECT", "").strip() or None,
            vertex_location=os.environ.get("VERTEX_LOCATION", "global"),  # newer Gemini models are served from "global" only
            max_upload_mb=_int("MAX_UPLOAD_MB", 30),
            max_sheets=_int("MAX_SHEETS", 30),
            max_rows=_int("MAX_ROWS", 500_000),
            chat_per_ip_limit=_int("CHAT_PER_IP_LIMIT", 30),
            chat_global_limit=_int("CHAT_GLOBAL_LIMIT", 400),
            upload_per_ip_limit=_int("UPLOAD_PER_IP_LIMIT", 20),
            upload_global_limit=_int("UPLOAD_GLOBAL_LIMIT", 200),
            log_level=os.environ.get("LOG_LEVEL", "INFO").upper(),
            on_cloud_run=bool(os.environ.get("K_SERVICE")),
            trusted_proxy_hops=_int("TRUSTED_PROXY_HOPS", 1),
            max_concurrent_uploads=_int("MAX_CONCURRENT_UPLOADS", 1),
            max_concurrent_queries=_int("MAX_CONCURRENT_QUERIES", 3),
            cors_origins=_list("CORS_ORIGINS"),
        )

    def check(self) -> None:
        """Refuse to start with settings that would fail silently in production."""
        if self.on_cloud_run and not self.gcs_bucket:
            raise RuntimeError(
                "GCS_BUCKET is not set. On Cloud Run datasets must be stored in Cloud Storage: "
                "local files live in memory and vanish when the instance stops."
            )
        if self.trusted_proxy_hops < 0 or self.max_concurrent_uploads < 1 or self.max_concurrent_queries < 1:
            raise RuntimeError("TRUSTED_PROXY_HOPS must be >= 0, and MAX_CONCURRENT_UPLOADS and MAX_CONCURRENT_QUERIES >= 1.")
