"""Read uploaded CSV / Excel files into clean, typed tables (one per CSV or sheet)."""
from __future__ import annotations

import csv
import datetime as dt
import io
import re
import zipfile
import zlib
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Optional
from xml.etree.ElementTree import ParseError

import numpy as np
import pandas as pd
from openpyxl.utils.exceptions import InvalidFileException

from .convert import NA_TOKENS, THRESHOLD, coerce_series

SUPPORTED = {".csv", ".xlsx", ".xlsm"}
HEADER_SCAN_ROWS = 10
ROW_SLACK = 100  # rows read past max_rows + HEADER_SCAN_ROWS before a file counts as too long
MAX_CELLS = 8_000_000  # cells across all files of one upload (~100 bytes each at peak while reading)
XLSX_MAX_UNCOMPRESSED = 300 * 2**20  # bytes of XML a workbook may expand to
_XLSX_UNPARSED = ("xl/media/", "xl/embeddings/", "xl/pivotCache/", "xl/printerSettings/", "docProps/")
# What corrupt workbooks raise (found by fuzzing): broken zip or XML, missing parts, bad
# attribute values (TypeError from openpyxl descriptors), inf/nan numbers (pandas int()).
# MemoryError and real bugs propagate.
_XLSX_ERRORS = (
    zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, KeyError, ValueError, TypeError,
    OverflowError, OSError, InvalidFileException, ParseError,
)
_SEP_LINE = re.compile(r'"?sep=(.)"?[ \t]*\r?\n')
_YEAR = re.compile(r"\s*(\d{4})(\.0+)?\s*")
_TOTAL = re.compile(r"(grand\s+)?(sub)?totals?\b", re.IGNORECASE)
_EU_NUMBER = re.compile(r"-?[^\d]*\d{1,3}(\.\d{3})*(,\d+)?[^\d]*|-?\d+,\d+")
_EU_DECIMAL = re.compile(r"\.\d{3},|,(\d{1,2}|\d{4,})(?!\d)")  # a comma that can't be grouping
_SWAP = str.maketrans(",.", ".,")
_CELL_TAGS = (b"<c ", b"<c>", b"<c/>", b":c ", b":c>", b":c/>")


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


@dataclass
class _Grid:
    label: str
    source: str
    stem: str
    grid: pd.DataFrame
    excel: bool = False
    decimal_comma: bool = False  # ';'-separated CSV: ',' may be the decimal mark


class _Limits:
    """Row cap per table and a cell budget shared by every file of the upload."""

    def __init__(self, max_rows: int):
        self.max_rows = max_rows
        self.row_cap = max_rows + HEADER_SCAN_ROWS + ROW_SLACK
        self.cells_left = MAX_CELLS

    def too_many_rows(self, name: str) -> IngestError:
        return IngestError(f"'{name}' has more than {self.max_rows:,} rows; the limit is {self.max_rows:,}.")

    def check(self, cells: int) -> None:
        if cells > self.cells_left:
            raise IngestError(
                f"The upload is too large: it has more than {MAX_CELLS:,} cells; the limit is {MAX_CELLS:,} cells."
            )

    def spend(self, cells: int) -> None:
        self.check(cells)
        self.cells_left -= cells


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


_blank_ufunc = np.frompyfunc(lambda v: _is_blank(v), 1, 1)  # looks _is_blank up per call (tests patch it)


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


def _is_year_or_date(v) -> bool:
    """A 4-digit year (1900-2100) or a date: a column header in 'region, 2022, 2023' style tables."""
    if isinstance(v, bool):
        return False
    if isinstance(v, (dt.date, np.datetime64)):
        return True
    if isinstance(v, (int, float, np.integer, np.floating)):
        return float(v).is_integer() and 1900 <= v <= 2100
    if isinstance(v, str):
        m = _YEAR.fullmatch(v)
        return bool(m) and 1900 <= int(m[1]) <= 2100
    return False


def _header_text(v) -> str:
    if isinstance(v, dt.datetime) and v.time() == dt.time():
        return v.date().isoformat()
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def _find_header(values: np.ndarray, blank: np.ndarray) -> Optional[int]:
    """Index of the header row among the first HEADER_SCAN_ROWS rows, or None.

    A header is texty and about as wide as the table: title rows like 'ACME Corp' or
    'Period:, Q1 2024' above a narrow table are skipped because they are much narrower.
    """
    window = min(HEADER_SCAN_ROWS, len(values))
    filled = (~blank[:window]).sum(axis=1)
    widest = filled.max()
    ncols = values.shape[1]

    def cells(i):
        return values[i][~blank[i]]

    def texty(i):
        return sum(not _looks_numeric(v) for v in cells(i))

    for i in range(window):
        if filled[i] < 2 or filled[i] < 0.8 * widest:
            continue
        if texty(i) >= 0.8 * filled[i]:
            return i
        if filled[i] == widest and _is_year_header(i, values, blank, cells):
            return i
    for i in range(window):  # fallback: e.g. a header with blank cells over text-only data
        if filled[i] >= 0.5 * ncols and texty(i) >= 0.8 * filled[i]:
            return i
    return None


def _is_year_header(i, values, blank, cells) -> bool:
    """'region, 2022, 2023, 2024' over data rows. Rows below must hold other numbers, so plain
    numeric data (including year columns) is not taken for a header."""
    row = cells(i)
    years = [v for v in row if _looks_numeric(v)]
    if not years or not all(_is_year_or_date(v) for v in years):
        return False
    if len({_header_text(v) for v in years}) < len(years):
        return False
    below = values[i + 1 : i + 1 + HEADER_SCAN_ROWS]
    below_blank = blank[i + 1 : i + 1 + HEADER_SCAN_ROWS]
    return any(
        _looks_numeric(v) and not _is_year_or_date(v)
        for r, b in zip(below, below_blank)
        for v in r[~b]
    )


def _grid_to_frame(
    grid: pd.DataFrame, source: str, warnings: list[str], excel: bool = False
) -> Optional[tuple[pd.DataFrame, list[str]]]:
    """Find the header row in a raw grid and return (body, headers), or None if no table.

    Drops blank rows and columns, trailing total rows, and columns whose header has no values
    (with a warning). The blank mask is computed once and sliced from then on.
    """
    values = grid.to_numpy(dtype=object)
    blank = _blank_ufunc(values).astype(bool) if values.size else np.ones(values.shape, dtype=bool)
    rows = ~blank.all(axis=1)
    cols = ~blank.all(axis=0)
    values, blank = values[rows][:, cols], blank[rows][:, cols]
    if values.shape[0] < 2 or values.shape[1] < 2:
        return None

    header_idx = _find_header(values, blank)
    if header_idx is None:
        return None
    headers = ["" if b else _header_text(v) for v, b in zip(values[header_idx], blank[header_idx])]
    body, body_blank = values[header_idx + 1 :], blank[header_idx + 1 :]
    if len(body) == 0:
        return None  # every row below the header was blank (blank rows are already gone)

    keep = ~body_blank.all(axis=0)
    for h, k in zip(headers, keep):
        if h and not k:
            why = " (formulas not calculated?)" if excel else ""
            warnings.append(f"Column '{h}' in {source} is empty{why} and was skipped.")
    headers = [h for h, k in zip(headers, keep) if k]
    body, body_blank = body[:, keep], body_blank[:, keep]
    if body.shape[1] < 2:
        return None

    totals = 0
    last = _total_label(body[-1], body_blank[-1]) if len(body) > 1 else None
    if last:
        totals = 1
        # A second total row only as 'Subtotal' + 'Total' or 'Total' + 'Grand total', so a product
        # called 'Total Gym' just above a 'Total' row stays.
        before = _total_label(body[-2], body_blank[-2]) if len(body) > 2 else None
        if before and (before.lower().startswith("sub") or last.lower().startswith("grand")):
            totals = 2
    if totals:
        body = body[: len(body) - totals]
        warnings.append(f"{source}: dropped {totals} total row{'s' if totals > 1 else ''} at the end of the table.")

    headers = [h or f"column_{i + 1}" for i, h in enumerate(headers)]
    return pd.DataFrame(body, dtype=object), headers


def _total_label(row: np.ndarray, blank: np.ndarray) -> Optional[str]:
    """The row's label if it is a 'Total' / 'Subtotal' / 'Grand total' row."""
    first = row[~blank][0]
    if isinstance(first, str) and _TOTAL.match(first.strip()):
        return first.strip()
    return None


def _decode(data: bytes, filename: str) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError:
            pass
    head = data[:4000]
    if len(head) >= 4 and head.count(0) > 0.3 * len(head):  # UTF-16 without a BOM
        encoding = "utf-16-le" if head[1::2].count(0) > head[0::2].count(0) else "utf-16-be"
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            pass
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        pass
    # Mostly UTF-8 with a few bad bytes: keep the UTF-8 text instead of turning every accent into mojibake.
    text = data.decode("utf-8-sig", errors="replace")
    if text.count("\ufffd") <= 0.001 * len(data) and re.search("[^\\x00-\\x7f\ufffd]", text):
        return text
    for encoding in ("cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise IngestError(f"Could not read '{filename}': unknown text encoding.")  # pragma: no cover


def _lines(text: str):
    """Yield lines lazily (io.StringIO would hold another, 4-bytes-per-char copy of the text)."""
    end_mark = "\n" if "\n" in text or "\r" not in text else "\r"  # old Mac files end lines with '\r'
    start = 0
    while start < len(text):
        end = text.find(end_mark, start)
        end = len(text) if end < 0 else end + 1
        yield text[start:end]
        start = end


def _read_csv(data: bytes, filename: str, limits: _Limits) -> tuple[pd.DataFrame, str]:
    """Return (raw grid, delimiter). Reading stops as soon as a limit is passed."""
    text = _decode(data, filename)
    sep = _SEP_LINE.match(text)  # Excel's 'sep=;' first line names the delimiter
    if sep:
        text = text[sep.end() :]
        dialect: type[csv.Dialect] | csv.Dialect = csv.excel
        delimiter = sep[1]
    else:
        try:
            dialect = csv.Sniffer().sniff(text[:20000], delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        delimiter = dialect.delimiter
    rows: list[list[str]] = []
    cells = 0
    try:
        for row in csv.reader(_lines(text), dialect, delimiter=delimiter):
            if not any(row):
                continue  # blank lines never matter, so they don't count toward the limits
            rows.append(row)
            cells += len(row)
            if len(rows) > limits.row_cap:
                raise limits.too_many_rows(filename)
            limits.check(cells)
    except csv.Error as e:
        raise IngestError(f"Could not parse '{filename}': {e}. Check for an unclosed quote.") from e
    del text
    width = max((len(r) for r in rows), default=0)
    limits.spend(len(rows) * width)
    for r in rows:
        if len(r) < width:
            r.extend([""] * (width - len(r)))  # in place: no padded copy of the grid
    return pd.DataFrame(rows, dtype=object), delimiter


def _check_xlsx_size(data: bytes, filename: str, limits: _Limits) -> None:
    """Refuse zip bombs before openpyxl parses anything: cap the XML size and count the cells."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            parts = [i for i in z.infolist() if not i.filename.startswith(_XLSX_UNPARSED)]
            if sum(i.file_size for i in parts) > XLSX_MAX_UNCOMPRESSED:
                raise IngestError(
                    f"'{filename}' is too large once unpacked; the limit is {XLSX_MAX_UNCOMPRESSED >> 20} MB of sheet data."
                )
            cells = strings = 0
            for info in parts:
                if info.filename.endswith(".xml"):
                    with z.open(info) as f:
                        c, s, rows = _count_tags(f)
                    # openpyxl scans a whole sheet when it has no <dimension> tag, before pandas
                    # can stop at nrows, so long sheets are refused here.
                    if rows > limits.row_cap:
                        raise limits.too_many_rows(filename)
                    cells, strings = cells + c, strings + s
    except _XLSX_ERRORS as e:
        raise IngestError(f"Could not read '{filename}'. Is it a valid Excel file?") from e
    limits.check(cells)
    limits.check(strings)


def _count_tags(f) -> tuple[int, int, int]:
    """Count cells, shared strings and non-empty rows in a streamed XML part, without parsing it."""
    def count(buf: bytes) -> np.ndarray:
        return np.array([
            sum(buf.count(t) for t in _CELL_TAGS),
            buf.count(b"<si>") + buf.count(b"<si "),
            buf.count(b"</row>") + buf.count(b":row>"),
        ])

    total = np.zeros(3, dtype=np.int64)
    tail = b""
    while chunk := f.read(1 << 20):
        buf = tail + chunk
        total += count(buf) - count(tail)  # tags inside the tail were counted last round
        tail = buf[-6:]
    cells, strings, rows = (int(n) for n in total)
    return cells, strings, rows


def _read_excel(data: bytes, filename: str, limits: _Limits, warnings: list[str]) -> list[tuple[str, pd.DataFrame]]:
    _check_xlsx_size(data, filename, limits)
    sheets = []
    try:
        with pd.ExcelFile(io.BytesIO(data), engine="openpyxl") as book:
            for ws in book.book.worksheets:
                if ws.sheet_state != "visible":
                    warnings.append(f"{filename} › {ws.title} skipped: hidden sheet.")
                    continue
                # nrows stops openpyxl after the cap instead of reading the whole sheet
                grid = pd.read_excel(book, sheet_name=ws.title, header=None, dtype=object, nrows=limits.row_cap + 1)
                if len(grid) > limits.row_cap:
                    raise limits.too_many_rows(f"{filename} › {ws.title}")
                limits.spend(grid.size)
                sheets.append((ws.title, grid))
    except _XLSX_ERRORS as e:  # corrupt files; MemoryError and the like propagate
        raise IngestError(f"Could not read '{filename}'. Is it a valid Excel file?") from e
    return sheets


def _coerce(col: pd.Series, decimal_comma: bool) -> tuple[pd.Series, Optional[str]]:
    """coerce_series, but in a ';'-separated CSV first try reading '1.250,50' as 1250.5.

    Only when the column is clearly European numbers (some comma can't be thousands
    grouping) and the swapped text really converts to numbers; otherwise the column is
    converted as is, so integers, '1.5', '1,250' and text never change.
    """
    if decimal_comma:
        present = [v.strip() for v in col if isinstance(v, str) and not _is_blank(v)]
        if (
            present
            and any(_EU_DECIMAL.search(v) for v in present)
            and sum(bool(_EU_NUMBER.fullmatch(v)) for v in present) >= THRESHOLD * len(present)
        ):
            series, hint = coerce_series(col.map(lambda v: v.translate(_SWAP) if isinstance(v, str) else v))
            if pd.api.types.is_numeric_dtype(series):
                return series, hint
    return coerce_series(col)


def ingest_files(
    files: list[tuple[str, bytes]], *, max_tables: int = 30, max_rows: int = 500_000
) -> IngestResult:
    if not files:
        raise IngestError("No files were uploaded.")

    result = IngestResult(tables=[])
    limits = _Limits(max_rows)
    grids: list[_Grid] = []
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
            grid, delimiter = _read_csv(data, filename, limits)
            grids.append(_Grid(stem, filename, stem, grid, decimal_comma=delimiter == ";"))
        else:
            for sheet, grid in _read_excel(data, filename, limits, result.warnings):
                grids.append(_Grid(str(sheet), f"{filename} › {sheet}", stem, grid, excel=True))

    parsed: list[tuple[_Grid, pd.DataFrame, list[str]]] = []
    for g in grids:
        found = _grid_to_frame(g.grid, g.source, result.warnings, g.excel) if not g.grid.empty else None
        g.grid = None  # free the raw grid as we go
        if found is None:
            result.warnings.append(f"{g.source} skipped: no table found.")
            continue
        body, headers = found
        if len(body) > max_rows:
            raise IngestError(f"'{g.source}' has {len(body):,} rows; the limit is {max_rows:,}.")
        parsed.append((g, body, headers))
        if len(parsed) > max_tables:  # before any column is converted
            raise IngestError(f"The upload has more than {max_tables} tables; the limit is {max_tables}.")
    if not parsed:
        detail = " ".join(result.warnings)
        raise IngestError(f"No tables were found in the uploaded files. {detail}".strip())

    used: set[str] = set()
    for g, body, headers in parsed:
        name = sql_name(g.label, "table")
        if name in used:
            name = sql_name(f"{g.stem}_{g.label}", "table")
        name = _dedupe(name, used)
        used.add(name)

        col_names: list[str] = []
        for i, header in enumerate(headers):
            col_names.append(_dedupe(sql_name(header, f"column_{i + 1}"), set(col_names)))
        frame = pd.DataFrame(index=body.index)
        labels: dict[str, str] = {}
        hints: dict[str, str] = {}
        for i, (col, header) in enumerate(zip(col_names, headers)):
            series, hint = _coerce(body[i], g.decimal_comma)
            frame[col] = series
            labels[col] = header
            if hint:
                hints[col] = hint
        result.tables.append(RawTable(name, g.label, g.source, frame, labels, hints))
    return result
