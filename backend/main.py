"""Savant AI: FastAPI app serving the datasets API and the built React SPA."""
from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from backend.api.datasets import router as datasets_router
from backend.config import Settings
from backend.datasets.llm import make_llm
from backend.datasets.ratelimit import RateLimiter
from backend.datasets.service import DatasetService
from backend.datasets.store import DatasetStore, make_store

_MISSING: Any = object()
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend_dist"


def create_app(settings: Optional[Settings] = None, *, llm: Any = _MISSING, store: Optional[DatasetStore] = None) -> FastAPI:
    settings = settings or Settings.from_env()
    logging.basicConfig(level=getattr(logging, settings.log_level, logging.INFO))
    if llm is _MISSING:
        llm = make_llm(settings.gemini_models, settings.gcp_project, settings.vertex_location, settings.ai_enabled)
    store = store or make_store(settings.gcs_bucket or None, settings.data_dir, settings.cache_dir, settings.cache_max_mb)

    app = FastAPI(title="Savant AI", description="Upload spreadsheets; get a dashboard and a chatbot for your data.", version="2.0.0")
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    app.state.settings = settings
    app.state.datasets = DatasetService(store, llm, max_tables=settings.max_sheets, max_rows=settings.max_rows)
    app.state.chat_limiter = RateLimiter(settings.chat_per_ip_limit, settings.chat_global_limit)
    app.include_router(datasets_router)

    @app.get("/healthz")
    def healthz():
        return {"status": "ok", "version": "2.0.0", "ai": llm is not None}

    # The SPA catch-all is registered last so /api/* and /healthz win.
    # (A root StaticFiles mount would intercept them.)
    if FRONTEND_DIST.is_dir():
        index = FRONTEND_DIST / "index.html"

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path.startswith("api/"):
                return FileResponse(index, status_code=404)
            candidate = (FRONTEND_DIST / full_path).resolve()
            if full_path and candidate.is_relative_to(FRONTEND_DIST) and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(index)

    return app


if __name__ == "__main__":
    import uvicorn

    # Production runs: uvicorn backend.main:create_app --factory --host 0.0.0.0 --port $PORT
    uvicorn.run("backend.main:create_app", factory=True, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
