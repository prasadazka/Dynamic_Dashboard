"""HTTP API for datasets.

Endpoints are sync (def) so FastAPI runs them in its thread pool, except upload: it checks the
size, takes a place among the uploads in progress (MAX_PENDING_UPLOADS, else 503 at once) and
checks the hourly upload limit before the multipart body is read, then processes in the pool.
There the memory-heavy part (reading, profiling, building DuckDB) waits up to UPLOAD_QUEUE_WAIT_S
for a heavy slot (MAX_CONCURRENT_UPLOADS, else 503); planning with Gemini runs after the slot is
released. Busy queries (503), storage and database failures are mapped to clean JSON errors in main.py.
"""
from __future__ import annotations

import json
import logging
from contextlib import contextmanager
from typing import Annotated, Any, Iterator, Optional

import duckdb
from fastapi import APIRouter, HTTPException, Query as QueryParam, Request
from pydantic import AfterValidator, BaseModel, Field, TypeAdapter, ValidationError, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from backend.datasets.db import QueryTimeout
from backend.datasets.ingest import IngestError
from backend.datasets.llm import LLMBusy, LLMError
from backend.datasets.query import Filter, Query, QueryError
from backend.datasets.service import ChatUnavailable, DatasetService, TableNotFound
from backend.datasets.store import DatasetNotFound

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/datasets", tags=["datasets"])

MAX_FILTERS = 20
MAX_FILTER_VALUES = 100
MAX_FILTERS_PARAM_CHARS = 8000
MULTIPART_SLACK_BYTES = 1024 * 1024  # boundaries and part headers on top of the file bytes
MAX_QUERY_ITEMS = 10  # measures, and group_by, of one POST /query
UPLOADS_BUSY = "The server is busy with other uploads. Please try again in a minute."


def _check_filter(f: Filter) -> Filter:
    if len(f.value) > MAX_FILTER_VALUES:
        raise ValueError(f"A filter can have at most {MAX_FILTER_VALUES} values.")
    if any(isinstance(v, (dict, list)) for v in f.value):
        raise ValueError("Filter values must be text, numbers, dates or true/false.")
    return f


ApiFilter = Annotated[Filter, AfterValidator(_check_filter)]
Filters = Annotated[list[ApiFilter], Field(max_length=MAX_FILTERS)]
_filters_adapter: TypeAdapter[list[Filter]] = TypeAdapter(Filters)


class QueryRequest(BaseModel):
    query: Query
    filters: Filters = []

    @model_validator(mode="after")
    def _bounded_query_filters(self) -> "QueryRequest":
        if len(self.query.measures) > MAX_QUERY_ITEMS or len(self.query.group_by) > MAX_QUERY_ITEMS:
            raise ValueError(f"A query can have at most {MAX_QUERY_ITEMS} measures and {MAX_QUERY_ITEMS} group_by.")
        self.query.filters = _filters_adapter.validate_python(self.query.filters)
        return self


class HistoryTurn(BaseModel):
    question: str = Field(max_length=2000)
    answer: str = Field(default="", max_length=8000)
    sql: list[Annotated[str, Field(max_length=4000)]] = Field(default=[], max_length=5)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    history: list[HistoryTurn] = Field(default=[], max_length=20)
    filters: Filters = []


def _service(request: Request) -> DatasetService:
    return request.app.state.datasets


def _client_ip(request: Request) -> str:
    """The visitor's IP for rate limiting.

    Each trusted proxy appends the address it received the request from to X-Forwarded-For,
    so only the last `trusted_proxy_hops` entries are real; anything before them is up to the client.
    """
    hops = request.app.state.settings.trusted_proxy_hops
    parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",")]
    if hops > 0 and len(parts) >= hops and parts[-hops]:
        return parts[-hops]
    return request.client.host if request.client else "unknown"


def _not_found() -> HTTPException:
    return HTTPException(404, "Dataset not found. It may have expired (datasets are kept for 30 days).")


class _TooLarge(Exception):
    pass


@router.post("")
async def upload(request: Request):
    """Multipart form with one or more `files`."""
    settings = request.app.state.settings
    limit = settings.max_upload_mb * 1024 * 1024
    too_large = HTTPException(413, f"The upload is larger than {settings.max_upload_mb} MB.")
    max_body = limit + MULTIPART_SLACK_BYTES
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise HTTPException(400, "Invalid Content-Length.") from None
    if declared > max_body:
        raise too_large

    pending = request.app.state.pending_uploads  # bounds the bodies held while uploads wait or plan
    if not pending.acquire(blocking=False):
        raise HTTPException(503, UPLOADS_BUSY)
    try:
        # After admission (a busy server doesn't use up the visitor's uploads), before the body is read.
        if not request.app.state.upload_limiter.allow(_client_ip(request)):
            raise HTTPException(429, "Too many uploads. Please try again later.")
        received = 0
        receive = request.receive

        async def counted_receive():  # also bounds bodies sent without a Content-Length
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > max_body:
                raise _TooLarge()
            return message

        try:
            form = await Request(request.scope, counted_receive).form()
        except _TooLarge:
            raise too_large from None
        try:
            files = [f for f in form.getlist("files") if isinstance(f, UploadFile)]
            if not files:
                raise HTTPException(400, "Please choose at least one file to upload.")
            return await run_in_threadpool(_process_upload, request, files, limit, too_large)
        finally:
            await form.close()
    finally:
        pending.release()


@contextmanager
def _heavy_slot(request: Request) -> Iterator[None]:
    """One of the MAX_CONCURRENT_UPLOADS slots for the memory-heavy phase, waited for in this worker thread."""
    slots = request.app.state.upload_slots
    if not slots.acquire(timeout=request.app.state.settings.upload_queue_wait_s):
        raise HTTPException(503, UPLOADS_BUSY)
    try:
        yield
    finally:
        slots.release()


def _process_upload(request: Request, files: list[UploadFile], limit: int, too_large: HTTPException) -> dict[str, Any]:
    received: list[tuple[str, bytes]] = []
    total = 0
    for f in files:
        data = f.file.read(limit + 1 - total)
        total += len(data)
        if total > limit:
            raise too_large
        received.append((f.filename or "upload.csv", data))
    for f in files:  # drop the spooled copies (in /tmp, which is memory on Cloud Run) before waiting
        f.file.close()
    try:
        return _service(request).create(received, heavy_slot=_heavy_slot(request))
    except IngestError as e:
        raise HTTPException(400, str(e)) from e


@router.get("/{dataset_id}")
def get_dataset(dataset_id: str, request: Request):
    try:
        return _service(request).get(dataset_id)
    except DatasetNotFound:
        raise _not_found() from None


def _parse_filters(filters: Optional[str]) -> list[Filter]:
    """The ?filters= JSON of /dashboard and /analytics; 400 when it isn't a valid filter list."""
    try:
        if filters and len(filters) > MAX_FILTERS_PARAM_CHARS:
            raise ValueError("filters too long")
        return _filters_adapter.validate_python(json.loads(filters)) if filters else []
    except (ValueError, TypeError, RecursionError, ValidationError) as e:
        raise HTTPException(400, "Invalid filters.") from e


@router.get("/{dataset_id}/dashboard")
def dashboard(dataset_id: str, request: Request, filters: Optional[str] = None):
    """filters: JSON list of {column, op, value}, e.g. [{"column":"customers.region","op":"in","value":["North"]}]."""
    parsed = _parse_filters(filters)
    try:
        return _service(request).dashboard(dataset_id, parsed)
    except DatasetNotFound:
        raise _not_found() from None


@router.get("/{dataset_id}/analytics")
def analytics(dataset_id: str, request: Request, filters: Optional[str] = None):
    """Insights, trends, drivers, breakdowns, gaps, correlations and outliers; filters as for /dashboard.
    A busy server (every query slot taken) is a 503 through main.py's handler."""
    parsed = _parse_filters(filters)
    try:
        return _service(request).analytics(dataset_id, parsed)
    except DatasetNotFound:
        raise _not_found() from None
    except QueryError as e:
        raise HTTPException(400, str(e)) from e
    except QueryTimeout as e:
        raise HTTPException(504, "The analysis took too long. Try a narrower filter.") from e


@router.get("/{dataset_id}/preview")
def preview(dataset_id: str, request: Request, table: str, limit: int = QueryParam(50, ge=1, le=100)):
    """The first `limit` rows of one table of the dataset."""
    try:
        return _service(request).preview(dataset_id, table, limit)
    except DatasetNotFound:
        raise _not_found() from None
    except TableNotFound:
        raise HTTPException(404, "This dataset has no such table.") from None
    except QueryError as e:
        raise HTTPException(400, str(e)) from e
    except QueryTimeout as e:
        raise HTTPException(504, "The preview took too long. Please try again.") from e


@router.post("/{dataset_id}/query")
def run_query(dataset_id: str, body: QueryRequest, request: Request):
    try:
        return _service(request).query(dataset_id, body.query, body.filters)
    except DatasetNotFound:
        raise _not_found() from None
    except QueryError as e:
        raise HTTPException(400, str(e)) from e
    except QueryTimeout as e:
        raise HTTPException(504, "The query took too long. Try fewer groups or a narrower filter.") from e
    except duckdb.Error as e:
        log.warning("Query on %s failed: %s", dataset_id, e)
        raise HTTPException(400, "This query couldn't be run on this dataset.") from e


@router.post("/{dataset_id}/chat")
def chat(dataset_id: str, body: ChatRequest, request: Request):
    service = _service(request)
    try:
        service.store.meta(dataset_id)  # 404 before spending a question
    except DatasetNotFound:
        raise _not_found() from None
    if service.llm is None:  # don't use up the visitor's questions when chat can't answer
        raise HTTPException(503, "The chatbot is not configured on this server.")
    if not request.app.state.chat_limiter.allow(_client_ip(request)):
        raise HTTPException(429, "You've reached the hourly question limit. Please try again later.")
    try:
        result = service.chat(dataset_id, body.question, [t.model_dump() for t in body.history], body.filters)
    except ChatUnavailable as e:
        raise HTTPException(503, str(e)) from e
    except LLMBusy as e:
        raise HTTPException(503, "The AI is busy right now. Please try again in a few seconds.") from e
    except LLMError as e:
        log.warning("Chat failed: %s", e)
        raise HTTPException(502, "Couldn't answer right now, please try again.") from e
    return {"answer": result.answer, "chart": result.chart, "table": result.table, "sql": result.sql, "followups": result.followups}
