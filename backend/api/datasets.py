"""HTTP API for datasets. Endpoints are sync (def) so FastAPI runs them in its thread pool."""
from __future__ import annotations

import json
import logging
from typing import Optional

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field, ValidationError

from backend.datasets.ingest import IngestError
from backend.datasets.llm import LLMBusy, LLMError
from backend.datasets.query import Filter, Query, QueryError
from backend.datasets.service import ChatUnavailable, DatasetService
from backend.datasets.store import DatasetNotFound

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/datasets", tags=["datasets"])


class QueryRequest(BaseModel):
    query: Query
    filters: list[Filter] = []


class HistoryTurn(BaseModel):
    question: str = Field(max_length=2000)
    answer: str = Field(default="", max_length=8000)
    sql: list[str] = []


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    history: list[HistoryTurn] = Field(default=[], max_length=20)
    filters: list[Filter] = []


def _service(request: Request) -> DatasetService:
    return request.app.state.datasets


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")


def _not_found() -> HTTPException:
    return HTTPException(404, "Dataset not found. It may have expired (datasets are kept for 30 days).")


@router.post("")
def upload(request: Request, files: list[UploadFile] = File(...)):
    limit = request.app.state.settings.max_upload_mb * 1024 * 1024
    received: list[tuple[str, bytes]] = []
    total = 0
    for f in files:
        data = f.file.read(limit + 1 - total)
        total += len(data)
        if total > limit:
            raise HTTPException(413, f"The upload is larger than {request.app.state.settings.max_upload_mb} MB.")
        received.append((f.filename or "upload.csv", data))
    try:
        return _service(request).create(received)
    except IngestError as e:
        raise HTTPException(400, str(e)) from e


@router.get("/{dataset_id}")
def get_dataset(dataset_id: str, request: Request):
    try:
        return _service(request).get(dataset_id)
    except DatasetNotFound:
        raise _not_found() from None


@router.get("/{dataset_id}/dashboard")
def dashboard(dataset_id: str, request: Request, filters: Optional[str] = None):
    """filters: JSON list of {column, op, value}, e.g. [{"column":"customers.region","op":"in","value":["North"]}]."""
    try:
        parsed = [Filter.model_validate(f) for f in json.loads(filters)] if filters else []
    except (ValueError, TypeError, ValidationError) as e:
        raise HTTPException(400, "Invalid filters.") from e
    try:
        return _service(request).dashboard(dataset_id, parsed)
    except DatasetNotFound:
        raise _not_found() from None


@router.post("/{dataset_id}/query")
def run_query(dataset_id: str, body: QueryRequest, request: Request):
    try:
        return _service(request).query(dataset_id, body.query, body.filters)
    except DatasetNotFound:
        raise _not_found() from None
    except QueryError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/{dataset_id}/chat")
def chat(dataset_id: str, body: ChatRequest, request: Request):
    service = _service(request)
    try:
        service.store.meta(dataset_id)  # 404 before spending a question
    except DatasetNotFound:
        raise _not_found() from None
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
