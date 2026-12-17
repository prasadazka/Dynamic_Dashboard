"""Describe each column: type, stats, role and formatting hint. Rules only, no AI."""
from __future__ import annotations

import re
from typing import Optional

import pandas as pd

from .convert import currency_code
from .ingest import RawTable
from .links import detect_links
from .models import ColumnProfile, DatasetProfile, TableProfile

_ID_TOKENS = {
    "id", "code", "key", "no", "number", "num", "uuid", "sku",
    "zip", "zipcode", "postcode", "pincode", "postal", "phone", "mobile", "fax",
}
_DIM_INT_TOKENS = {"month", "quarter", "week", "level", "tier", "grade", "type", "class", "category", "group", "zone", "region", "center"}
_CURRENCY_TOKENS = {
    "price", "cost", "amount", "revenue", "sales", "salary", "fare", "spend", "income", "balance",
    "tuition", "scholarship", "fee", "fees", "profit", "debit", "credit", "discount", "payment", "budget",
}
_COUNT_TOKENS = {"units", "qty", "quantity", "count"}
_PERCENT_TOKENS = {"pct", "percent", "percentage"}
_MAYBE_PERCENT_TOKENS = {"rate", "ratio", "yield", "share", "margin"}  # percent only when values sit in 0..100
_PAY_RATE_TOKENS = {"hourly", "daily", "weekly", "hour", "day", "pay", "wage", "billing"}  # with 'rate': money per unit
_NOT_PERCENT_RATE_TOKENS = _PAY_RATE_TOKENS | {"exchange", "fx"}
_CODE = re.compile(r"[A-Za-z0-9_\-./#]*\d[A-Za-z0-9_\-./#]*")  # 'TXN001', 'Truck-101'
_RATING_TOKENS = {"rating", "score", "gpa", "performance", "satisfaction", "stars", "nps"}


def tokens(label: str) -> list[str]:
    """'clickThroughRate' -> ['click', 'through', 'rate']."""
    s = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", str(label))
    return [t for t in re.split(r"[^a-zA-Z0-9]+", s.lower()) if t]


def _dtype(s: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(s):
        return "boolean"
    if pd.api.types.is_datetime64_any_dtype(s):
        return "date"
    if pd.api.types.is_integer_dtype(s):
        return "integer"
    if pd.api.types.is_numeric_dtype(s):
        return "number"
    return "text"


def _scalar(v):
    if isinstance(v, pd.Timestamp):
        return v.date().isoformat() if v == v.normalize() else v.isoformat()
    if hasattr(v, "item"):
        v = v.item()
    if isinstance(v, float):
        return round(v, 4)
    return v


def _calendar_years(present: pd.Series) -> bool:
    values = present.astype("float64")
    return not values.empty and bool((values % 1 == 0).all() and values.between(1900, 2100).all())


def _role(dtype: str, toks: list[str], present: pd.Series, distinct: int) -> str:
    last = toks[-1] if toks else ""
    n = len(present)
    uniqueness = distinct / n if n else 0
    if dtype == "date":
        return "date"
    if dtype == "boolean":
        return "dimension"
    if last in _ID_TOKENS:
        # A code with few repeating values ('country_code', 'store_no') is a category to chart and filter by.
        return "dimension" if distinct <= 50 and uniqueness < 0.5 else "id"
    if dtype in ("integer", "number"):
        if dtype == "integer" and ((last == "year" and "per" not in toks) or (distinct <= 12 and set(toks) & _DIM_INT_TOKENS)):
            return "dimension"
        if "year" in toks and "per" not in toks and _calendar_years(present):  # 'year_built', 'year_of_birth'
            return "dimension"
        return "measure"
    text = present.astype(str)
    avg_len = text.str.len().mean() if n else 0
    if avg_len > 60:
        return "text"
    # Unique values that are long, or read like sentences, are free text (notes, comments), not labels.
    if uniqueness >= 0.9 and (avg_len > 40 or (avg_len > 20 and text.str.split().str.len().mean() >= 5)):
        return "text"
    if uniqueness >= 0.98 and n >= 20 and present.astype(str).str.fullmatch(_CODE).mean() >= 0.9:
        return "id"
    return "dimension"


def _hint(role: str, toks: list[str], value_hint: Optional[str], lo, hi) -> Optional[str]:
    if role != "measure":
        return None
    if value_hint:
        return value_hint
    t = set(toks)
    if t & _PERCENT_TOKENS:
        return "percent"
    if t & _RATING_TOKENS:
        return "rating"
    if t & _CURRENCY_TOKENS and not (t & _COUNT_TOKENS or {"unit", "sales"} <= t):
        return "currency"
    if "rate" in t and t & _PAY_RATE_TOKENS:
        return "currency"
    if (t & _MAYBE_PERCENT_TOKENS and not t & _NOT_PERCENT_RATE_TOKENS
            and lo is not None and 0 <= lo and hi <= 100):
        return "percent"
    return None


def profile_column(name: str, label: str, s: pd.Series, value_hint: Optional[str] = None) -> ColumnProfile:
    present = s.dropna()
    rows = len(s)
    dtype = _dtype(s)
    distinct = int(present.nunique())
    toks = tokens(label)
    lo = hi = mean = None
    if dtype in ("integer", "number") and not present.empty:
        lo, hi, mean = _scalar(present.min()), _scalar(present.max()), round(float(present.mean()), 4)
    elif dtype == "date" and not present.empty:
        lo, hi = _scalar(present.min()), _scalar(present.max())
    role = _role(dtype, toks, present, distinct)
    top_values: list[dict] = []
    if dtype in ("text", "boolean", "integer") and 0 < distinct <= 50:
        counts = present.astype(str).value_counts().head(10)
        top_values = [{"value": k, "count": int(v)} for k, v in counts.items()]
    samples = [str(_scalar(v))[:60] for v in present.drop_duplicates().head(5)]
    hint = _hint(role, toks, value_hint, lo, hi)
    return ColumnProfile(
        name=name,
        label=label,
        dtype=dtype,
        role=role,
        hint=hint,
        currency=currency_code(value_hint) if hint == "currency" else None,
        null_pct=round(100 * (1 - len(present) / rows), 1) if rows else 0.0,
        distinct=distinct,
        min=lo,
        max=hi,
        mean=mean,
        top_values=top_values,
        samples=samples,
    )


def profile_table(table: RawTable) -> TableProfile:
    columns = [
        profile_column(col, table.labels.get(col, col), table.frame[col], table.hints.get(col))
        for col in table.frame.columns
    ]
    return TableProfile(name=table.name, label=table.label, source=table.source, rows=len(table.frame), columns=columns)


def profile_dataset(tables: list[RawTable]) -> DatasetProfile:
    profiles = {t.name: profile_table(t) for t in tables}
    links = detect_links(tables, profiles)
    # A code column on either side of a link is a join key, not a category: its attributes come from the linked table.
    for link in links:
        for table, column in ((link.from_table, link.from_column), (link.to_table, link.to_column)):
            col = profiles[table].column(column)
            if col.role == "dimension" and col.dtype != "boolean" and tokens(col.label)[-1:] and tokens(col.label)[-1] in _ID_TOKENS:
                col.role = "id"
    return DatasetProfile(tables=list(profiles.values()), links=links)
