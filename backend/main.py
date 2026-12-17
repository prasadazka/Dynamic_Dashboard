"""Savant AI: FastAPI app serving the datasets API and the built React SPA."""
from __future__ import annotations

import logging
import os
import threading
from pathlib import Path
from typing import Any, Optional

import duckdb
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend.api.datasets import router as datasets_router
from backend.config import Settings
from backend.datasets.db import QueryBusy, configure_query_slots
from backend.datasets.llm import make_llm
from backend.datasets.ratelimit import RateLimiter
from backend.datasets.service import DatasetService
from backend.datasets.store import DatasetStore, make_store

_MISSING: Any = object()
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend_dist"
log = logging.getLogger(__name__)

# Vite names files under /assets/ by content hash: a changed file gets a new name, so browsers
# may keep them for good. index.html (and the SPA fallback) must be revalidated on every visit so
# a deploy reaches users at once; FileResponse sends ETag and Last-Modified for that.
ASSET_CACHE = "public, max-age=31536000, immutable"
PAGE_CACHE = "no-cache"
API_CACHE = "no-store"  # dataset metadata, dashboards and answers: never kept by browsers or proxies


class NoStoreAPI:
    """Adds Cache-Control: no-store to /api/ and /healthz responses that set no Cache-Control."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if not (path == "/api" or path.startswith("/api/") or path == "/healthz"):
            await self.app(scope, receive, send)
            return

        async def send_no_store(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                if not any(name.lower() == b"cache-control" for name, _ in headers):
                    headers.append((b"cache-control", API_CACHE.encode()))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_no_store)


def _add_error_handlers(app: FastAPI) -> None:
    """Failures below the API (busy, storage, database files) as clean JSON with a generic message."""

    def busy(request: Request, exc: Exception):
        return JSONResponse({"detail": "The server is busy right now. Please try again in a few seconds."}, status_code=503)

    def database(request: Request, exc: Exception):
        log.error("Database error on %s %s: %s", request.method, request.url.path, exc)
        return JSONResponse({"detail": "Something went wrong reading this dataset. Please try again."}, status_code=500)

    app.add_exception_handler(QueryBusy, busy)
    app.add_exception_handler(duckdb.Error, database)
    try:
        from google.api_core.exceptions import GoogleAPIError
    except ImportError:  # pragma: no cover - google-cloud-storage is a production dependency
        return

    def storage(request: Request, exc: Exception):
        log.error("Cloud Storage error on %s %s: %r", request.method, request.url.path, exc)
        return JSONResponse({"detail": "Storage is unavailable right now. Please try again in a minute."}, status_code=503)

    app.add_exception_handler(GoogleAPIError, storage)


def create_app(settings: Optional[Settings] = None, *, llm: Any = _MISSING, store: Optional[DatasetStore] = None) -> FastAPI:
    settings = settings or Settings.from_env()
    settings.check()
    logging.basicConfig(level=getattr(logging, settings.log_level, logging.INFO))
    if llm is _MISSING:
        llm = make_llm(
            settings.gemini_models, settings.gcp_project, settings.vertex_location, settings.ai_enabled, thinking=settings.gemini_thinking
        )
    store = store or make_store(settings.gcs_bucket or None, settings.data_dir, settings.cache_dir, settings.cache_max_mb)

    docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.on_cloud_run else {}
    app = FastAPI(
        title="Savant AI", description="Upload spreadsheets; get a dashboard and a chatbot for your data.", version="2.0.0", **docs
    )
    if settings.cors_origins:  # the SPA is same-origin (and proxied by Vite in development): no CORS by default
        app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])
    # Compress responses of 1 KB or more (the JS bundle, the CSS, dashboard and analytics JSON) for
    # clients that accept gzip. Request bodies (uploads) are not touched. Level 6: nearly the size
    # of level 9 at a fraction of the CPU; hashed assets are then cached by the browser for good.
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)
    app.add_middleware(NoStoreAPI)
    app.state.settings = settings
    app.state.datasets = DatasetService(store, llm, max_tables=settings.max_sheets, max_rows=settings.max_rows)
    app.state.chat_limiter = RateLimiter(settings.chat_per_ip_limit, settings.chat_global_limit)
    app.state.upload_limiter = RateLimiter(settings.upload_per_ip_limit, settings.upload_global_limit)
    app.state.pending_uploads = threading.BoundedSemaphore(settings.max_pending_uploads)  # receiving, waiting, building, planning
    app.state.upload_slots = threading.BoundedSemaphore(settings.max_concurrent_uploads)  # the memory-heavy phase only
    configure_query_slots(settings.max_concurrent_queries)  # process-wide, like DuckDB's memory
    _add_error_handlers(app)
    app.include_router(datasets_router)

    def health():
        return {"status": "ok", "version": "2.0.0", "ai": llm is not None}

    # Cloud Run reserves /healthz (Google answers it, the app never sees it): check the deployed
    # service at /api/health. /healthz stays for local use.
    app.get("/api/health")(health)
    app.get("/healthz")(health)

    # The SPA catch-all is registered last so /api/* and /healthz win.
    # (A root StaticFiles mount would intercept them.)
    dist = FRONTEND_DIST.resolve()
    if dist.is_dir():
        index = dist / "index.html"
        assets = dist / "assets"

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                return JSONResponse({"detail": "Not Found"}, status_code=404)
            if full_path and not any(bad in full_path for bad in ("..", ":", "\\", "\0")):
                try:
                    candidate = (dist / full_path).resolve()
                    if candidate.is_relative_to(dist) and candidate.is_file() and candidate != index:
                        hashed = candidate.is_relative_to(assets)
                        return FileResponse(candidate, headers={"Cache-Control": ASSET_CACHE if hashed else PAGE_CACHE})
                except (OSError, ValueError):  # NUL bytes, names too long, ...
                    pass
            return FileResponse(index, headers={"Cache-Control": PAGE_CACHE})

    return app


if __name__ == "__main__":
    import uvicorn

    # Production runs: uvicorn backend.main:create_app --factory --host 0.0.0.0 --port $PORT
    uvicorn.run("backend.main:create_app", factory=True, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
