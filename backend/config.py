"""Settings, read once from the environment (and backend/.env in development)."""
from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _bool(name: str, default: bool) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    gcs_bucket: str  # empty -> store datasets under data_dir (development)
    data_dir: Path
    cache_dir: Path
    cache_max_mb: int  # Cloud Run's /tmp is in memory: keep this well under the instance memory
    ai_enabled: bool
    gemini_models: list[str]  # preferred first; later ones are fallbacks
    gcp_project: str
    vertex_location: str
    max_upload_mb: int
    max_sheets: int
    max_rows: int
    chat_per_ip_limit: int
    chat_global_limit: int
    log_level: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            gcs_bucket=os.environ.get("GCS_BUCKET", ""),
            data_dir=Path(os.environ.get("DATA_DIR", BACKEND_DIR / "local_data")),
            cache_dir=Path(os.environ.get("CACHE_DIR", Path(tempfile.gettempdir()) / "savant-cache")),
            cache_max_mb=_int("CACHE_MAX_MB", 512),
            ai_enabled=_bool("AI_ENABLED", True),
            gemini_models=[m.strip() for m in os.environ.get("GEMINI_MODELS", "gemini-4-argon,gemini-3.8-flash").split(",") if m.strip()],
            gcp_project=os.environ.get("GOOGLE_CLOUD_PROJECT", "dynamicai-496506"),
            vertex_location=os.environ.get("VERTEX_LOCATION", "global"),  # newer Gemini models are served from "global" only
            max_upload_mb=_int("MAX_UPLOAD_MB", 30),
            max_sheets=_int("MAX_SHEETS", 30),
            max_rows=_int("MAX_ROWS", 500_000),
            chat_per_ip_limit=_int("CHAT_PER_IP_LIMIT", 30),
            chat_global_limit=_int("CHAT_GLOBAL_LIMIT", 400),
            log_level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        )
