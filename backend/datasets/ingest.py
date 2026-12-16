"""Read uploaded CSV / Excel files into clean, typed tables (one per CSV or sheet)."""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Optional

import pandas as pd

from .convert import NA_TOKENS, coerce_series

SUPPORTED = {".csv", ".xlsx", ".xlsm"}
HEADER_SCAN_ROWS = 10


class IngestError(Exception):
    """The upload can't be used at all. The message is shown to the user."""


@dataclass
class RawTable:
    name: str  # SQL-safe table name
    label: str  # sheet name or file stem, for display
    source: str  # "file.xlsx › Sheet1" or "file.csv"
    frame: pd.DataFrame  # columns use SQL-safe names
    labels: dict[str, str]  # column name -> original header
    hints: dict[str, str]  # column name -> value hint found while converting


@dataclass
class IngestResult:
    tables: list[RawTable]
    warnings: list[str] = field(default_factory=list)


def sql_name(label: str, fallback: str) -> str:
    """'Order Lines' -> 'order_lines', 'customerId' -> 'customer_id'."""
    s = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", str(label))
    s = re.sub(r"[^0-9a-zA-Z]+", "_", s).strip("_").lower()
    if not s:
        s = fallback
    if s[0].isdigit():
        s = f"t_{s}"
    return s


def _dedupe(name: str, used: set[str]) -> str:
    candidate, n = name, 2
    while candidate in used:
        candidate, n = f"{name}_{n}", n + 1
    return candidate


def _is_blank(v) -> bool:
    if v is None:
        return True
    if isinstance(v, str):
        return v.strip().lower() in NA_TOKENS
    try:
        return bool(pd.isna(v))
    except (TypeError, ValueError):
        return False


def _looks_numeric(v) -> bool:
    if isinstance(v, bool):
        return False
    if isinstance(v, (int, float)):
        return True
    if isinstance(v, str):
        try:
            float(v.replace(",", "").replace("$", "").replace("%", "").strip())
            return True
        except ValueError:
            return False
    return True  # dates and other objects are data, not headers


def _grid_to_frame(grid: pd.DataFrame) -> Optional[tuple[pd.DataFrame, list[str]]]:
    """Find the header row in a raw grid and return (body, headers), or None if no table."""
    blank = grid.map(_is_blank)
    grid = grid.loc[~blank.all(axis=1), ~blank.all(axis=0)]
    if grid.shape[0] < 2 or grid.shape[1] < 2:
        return None
    blank = grid.map(_is_blank)
    ncols = grid.shape[1]

    header_idx = None
    for i in range(min(HEADER_SCAN_ROWS, len(grid))):
        filled = [v for v, b in zip(grid.iloc[i], blank.iloc[i]) if not b]
        texty = sum(not _looks_numeric(v) for v in filled)
        if len(filled) >= 0.5 * ncols and texty >= 0.8 * len(filled):
            header_idx = i
            break
    if header_idx is None:
        return None

    headers = [
        "" if b else str(v).strip() for v, b in zip(grid.iloc[header_idx], blank.iloc[header_idx])
    ]
    body = grid.iloc[header_idx + 1 :]
    body_blank = body.map(_is_blank)
    body = body.loc[~body_blank.all(axis=1)]
    if body.empty:
        return None
    keep = ~body.map(_is_blank).all(axis=0)
    headers = [h for h, k in zip(headers, keep) if k]
    body = body.loc[:, keep]
    if body.shape[1] < 2:
        return None
    headers = [h or f"column_{i + 1}" for i, h in enumerate(headers)]
    body = body.reset_index(drop=True)
    body.columns = range(body.shape[1])
    return body, headers


def _read_csv(data: bytes, filename: str) -> pd.DataFrame:
    for encoding in ("utf-8-sig", "latin-1"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:  # pragma: no cover - latin-1 decodes anything
        raise IngestError(f"Could not read '{filename}': unknown text encoding.")
    try:
        dialect = csv.Sniffer().sniff(text[:20000], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows:
        return pd.DataFrame()
    width = max(len(r) for r in rows)
    return pd.DataFrame([r + [""] * (width - len(r)) for r in rows], dtype=object)


def _read_excel(data: bytes, filename: str) -> dict[str, pd.DataFrame]:
    try:
        return pd.read_excel(io.BytesIO(data), sheet_name=None, header=None, dtype=object, engine="openpyxl")
    except Exception as e:  # openpyxl raises many types for corrupt files
        raise IngestError(f"Could not read '{filename}'. Is it a valid Excel file?") from e


def ingest_files(
    files: list[tuple[str, bytes]], *, max_tables: int = 30, max_rows: int = 500_000
) -> IngestResult:
    if not files:
        raise IngestError("No files were uploaded.")

    grids: list[tuple[str, str, str, pd.DataFrame]] = []  # (label, source, file stem, grid)
    for filename, data in files:
        ext = PurePath(filename).suffix.lower()
        stem = PurePath(filename).stem
        if ext == ".xls":
            raise IngestError(f"'{filename}' is an old .xls file. Please save it as .xlsx and upload again.")
        if ext not in SUPPORTED:
            raise IngestError(f"'{filename}' is not supported. Upload .csv or .xlsx files.")
        if not data:
            raise IngestError(f"'{filename}' is empty.")
        if ext == ".csv":
            grids.append((stem, filename, stem, _read_csv(data, filename)))
        else:
            for sheet, grid in _read_excel(data, filename).items():
                grids.append((str(sheet), f"{filename} › {sheet}", stem, grid))

    result = IngestResult(tables=[])
    used: set[str] = set()
    for label, source, stem, grid in grids:
        parsed = _grid_to_frame(grid) if not grid.empty else None
        if parsed is None:
            result.warnings.append(f"{source} skipped: no table found.")
            continue
        body, headers = parsed
        if len(body) > max_rows:
            raise IngestError(f"'{source}' has {len(body):,} rows; the limit is {max_rows:,}.")
        name = sql_name(label, "table")
        if name in used:
            name = sql_name(f"{stem}_{label}", "table")
        name = _dedupe(name, used)
        used.add(name)

        col_names: list[str] = []
        for i, header in enumerate(headers):
            col_names.append(_dedupe(sql_name(header, f"column_{i + 1}"), set(col_names)))
        frame = pd.DataFrame(index=body.index)
        labels: dict[str, str] = {}
        hints: dict[str, str] = {}
        for i, (col, header) in enumerate(zip(col_names, headers)):
            series, hint = coerce_series(body[i])
            frame[col] = series
            labels[col] = header
            if hint:
                hints[col] = hint
        result.tables.append(RawTable(name, label, source, frame, labels, hints))

    if not result.tables:
        detail = " ".join(result.warnings)
        raise IngestError(f"No tables were found in the uploaded files. {detail}".strip())
    if len(result.tables) > max_tables:
        raise IngestError(f"The upload has {len(result.tables)} tables; the limit is {max_tables}.")
    return result
