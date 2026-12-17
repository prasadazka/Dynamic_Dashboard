"""DuckDB storage for a dataset and safe, time-limited query execution."""
from __future__ import annotations

import datetime as dt
import decimal
import math
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Optional

import duckdb

from .ingest import RawTable


class QueryTimeout(Exception):
    pass


class QueryBusy(Exception):
    """Every query slot stayed taken for QUERY_SLOT_WAIT_S: the server is busy (HTTP 503)."""


def quote(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


BUILD_MEMORY_LIMIT = "512MB"
BUILD_THREADS = 2


def build_database(path: Path, tables: list[RawTable]) -> None:
    con = duckdb.connect(str(path), config={"memory_limit": BUILD_MEMORY_LIMIT, "threads": BUILD_THREADS})
    try:
        for table in tables:
            con.register("_frame", table.frame)
            con.execute(f"CREATE TABLE {quote(table.name)} AS SELECT * FROM _frame")
            con.unregister("_frame")
    finally:
        con.close()


READONLY_MEMORY_LIMIT = "256MB"
READONLY_THREADS = 2

# Connections to the same file share one DuckDB instance, so these settings are
# shared too. lock_configuration comes last: once it is set, SET/RESET/PRAGMA of
# any option fails, so a query can't raise its own limits or re-enable access.
READONLY_CONFIG: dict[str, Any] = {
    "enable_external_access": False,
    "autoload_known_extensions": False,
    "autoinstall_known_extensions": False,
    "memory_limit": READONLY_MEMORY_LIMIT,
    "threads": READONLY_THREADS,
    "max_temp_directory_size": "0B",  # no spilling to disk
    "lock_configuration": True,
}


@contextmanager
def open_readonly(path: Path) -> Iterator[duckdb.DuckDBPyConnection]:
    """Read-only connection that can't touch files or the network, with capped, locked resources."""
    con = duckdb.connect(str(path), read_only=True, config=dict(READONLY_CONFIG))
    try:
        yield con
    finally:
        con.close()


# Queries running at once in this process (dashboards, /query, chat). Each read-only DuckDB
# instance may use up to READONLY_MEMORY_LIMIT, so this caps their memory together.
# run_query takes a slot per statement and never while holding one, so a dashboard's many
# queries on one connection can't deadlock.
DEFAULT_QUERY_SLOTS = 3
QUERY_SLOT_WAIT_S = 10.0
_query_slots = threading.BoundedSemaphore(DEFAULT_QUERY_SLOTS)


def configure_query_slots(n: int) -> None:
    """Set the number of query slots (MAX_CONCURRENT_QUERIES); call at startup."""
    global _query_slots
    _query_slots = threading.BoundedSemaphore(max(1, int(n)))


def json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return None if math.isnan(value) or math.isinf(value) else value
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, dt.datetime):
        return value.date().isoformat() if value.time() == dt.time(0) else value.isoformat()
    if isinstance(value, (dt.date, dt.time)):
        return value.isoformat()
    return str(value)


def run_query(
    con: duckdb.DuckDBPyConnection,
    sql: str,
    params: Optional[list[Any]] = None,
    *,
    timeout_s: float = 10.0,
    max_rows: int = 1000,
) -> tuple[list[str], list[list[Any]], bool]:
    """Run SQL and return (columns, rows, more_rows_exist). Raises QueryBusy, QueryTimeout or duckdb.Error."""
    slots = _query_slots
    if not slots.acquire(timeout=QUERY_SLOT_WAIT_S):
        raise QueryBusy("All query slots are taken.")
    try:
        timer = threading.Timer(timeout_s, con.interrupt)
        timer.start()
        try:
            cursor = con.execute(sql, params or [])
            columns = [d[0] for d in cursor.description]
            rows = cursor.fetchmany(max_rows + 1)
        except duckdb.InterruptException as e:
            raise QueryTimeout(f"The query took longer than {timeout_s:g} seconds.") from e
        finally:
            timer.cancel()
    finally:
        slots.release()
    more = len(rows) > max_rows
    return columns, [[json_safe(v) for v in row] for row in rows[:max_rows]], more
