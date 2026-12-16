"""Turn raw cell values into typed columns (numbers, dates, booleans).

Conservative by design: a column is converted only when at least 95% of its
non-empty values convert cleanly; otherwise it stays text. Values that fail to
convert in a converted column become null.
"""
from __future__ import annotations

import re
from typing import Optional

import pandas as pd

THRESHOLD = 0.95
NA_TOKENS = {"", "na", "n/a", "null", "none", "nan", "-", "--", "nat"}
_CURRENCY = "$€£₹¥"
_BOOL_TRUE = {"true", "yes", "y"}
_BOOL_FALSE = {"false", "no", "n"}
_PLAIN_NUMBER = re.compile(r"[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?")
_LEADING_ZERO = re.compile(r"^0\d")
_DATE_LIKE = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}")


def parse_number(text: str) -> tuple[Optional[float], Optional[str]]:
    """Parse '1,250', '$1.2k', '(300)', '12%'. Returns (value, hint) or (None, None)."""
    t = text.strip()
    if not t:
        return None, None
    negative = t.startswith("(") and t.endswith(")")
    if negative:
        t = t[1:-1].strip()
    hint = None
    if t[:1] in _CURRENCY:
        hint, t = "currency", t[1:].strip()
    elif t[:2] in ("-$", "-€", "-£", "-₹", "-¥"):
        hint, t, negative = "currency", t[2:].strip(), True
    elif t[-1:] in _CURRENCY:
        hint, t = "currency", t[:-1].strip()
    multiplier = 1.0
    if t.endswith("%"):
        hint, t = "percent", t[:-1].strip()
    elif t[-1:] in ("k", "K"):
        multiplier, t = 1e3, t[:-1]
    elif t[-1:] in ("m", "M"):
        multiplier, t = 1e6, t[:-1]
    elif t[-1:] in ("b", "B"):
        multiplier, t = 1e9, t[:-1]
    t = t.replace(",", "").replace(" ", "")
    if not _PLAIN_NUMBER.fullmatch(t):
        return None, None
    value = float(t) * multiplier
    return (-value if negative else value), hint


def _clean_text(series: pd.Series) -> pd.Series:
    """Strip strings and turn NA-like tokens into None. Keeps the original index."""
    def clean(v):
        if v is None:
            return None
        if not isinstance(v, str):
            try:
                if pd.isna(v):
                    return None
            except (TypeError, ValueError):
                pass
            v = str(v)
        v = v.strip()
        return None if v.lower() in NA_TOKENS else v

    return pd.Series([clean(v) for v in series], index=series.index, dtype=object)


def coerce_series(series: pd.Series) -> tuple[pd.Series, Optional[str]]:
    """Return (typed series, value hint). Hint is 'currency' or 'percent' when most values carry it."""
    if pd.api.types.is_bool_dtype(series) or pd.api.types.is_datetime64_any_dtype(series):
        return series, None
    if pd.api.types.is_numeric_dtype(series):
        return _maybe_integer(series.astype(float)), None

    text = _clean_text(series)
    present = text.dropna()
    if present.empty:
        return text, None
    n = len(present)
    lowered = present.str.lower()

    # Booleans
    if lowered.isin(_BOOL_TRUE | _BOOL_FALSE).mean() >= THRESHOLD:
        def to_bool(v):
            if v is None:
                return None
            v = v.lower()
            return True if v in _BOOL_TRUE else (False if v in _BOOL_FALSE else None)

        return pd.Series([to_bool(v) for v in text], index=text.index, dtype="boolean"), None

    # Numbers (but not codes with leading zeros like '00123')
    if present.str.match(_LEADING_ZERO).mean() <= 0.10:
        parsed = present.map(parse_number)
        values = parsed.map(lambda p: p[0])
        ok = values.notna()
        if ok.sum() / n >= THRESHOLD:
            hints = parsed[ok].map(lambda p: p[1])
            hint = None
            for candidate in ("currency", "percent"):
                if (hints == candidate).mean() >= 0.5:
                    hint = candidate
            numbers = pd.Series(float("nan"), index=text.index, dtype=float)
            numbers.loc[values[ok].index] = values[ok].astype(float)
            return _maybe_integer(numbers), hint

    # Dates
    if present.str.contains(_DATE_LIKE).mean() >= THRESHOLD:
        dates = pd.to_datetime(present, errors="coerce", format="mixed")
        if dates.notna().sum() / n >= THRESHOLD:
            return dates.reindex(text.index), None

    return text, None


def _maybe_integer(numbers: pd.Series) -> pd.Series:
    present = numbers.dropna()
    if not present.empty and (present % 1 == 0).all() and present.abs().max() < 2**53:
        return numbers.astype("Int64")
    return numbers
