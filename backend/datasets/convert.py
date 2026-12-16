"""Turn raw cell values into typed columns (numbers, dates, booleans).

Conservative by design: a column is converted only when at least 95% of its
non-empty values convert cleanly; otherwise it stays text. Values that fail to
convert in a converted column become null.
"""
from __future__ import annotations

import math
import re
import warnings
from datetime import datetime
from typing import Optional

import pandas as pd
from pandas.tseries.api import guess_datetime_format

THRESHOLD = 0.95
NA_TOKENS = {
    "", "na", "n/a", "null", "none", "nan", "-", "--", "nat", "—", "–",
    # Excel error values
    "#n/a", "#div/0!", "#value!", "#ref!", "#name?", "#num!", "#null!",
}
_CURRENCY = "$€£₹¥"
_CURRENCY_CODES = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR", "¥": "JPY"}
_CURRENCY_SYMBOL = re.compile(f"[{re.escape(_CURRENCY)}]")
_BOOL_TRUE = {"true", "yes", "y"}
_BOOL_FALSE = {"false", "no", "n"}
_PLAIN_NUMBER = re.compile(r"[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?")
# Commas only as western (1,234,567) or Indian (12,34,567) thousands grouping.
_GROUPED_NUMBER = re.compile(r"[-+]?(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})*,\d{3})(\.\d*)?")
# Codes, not numbers: leading-zero codes ('02134') and 16+ digit IDs (a float would lose digits).
_CODE_LIKE = re.compile(r"0\d+|[-+]?\d{16,}")
_DATE_LIKE = re.compile(
    r"(?<!\d)(?:19|20)\d{2}(?!\d)"
    r"|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}"
    r"|(?<!\d)\d{1,2}-[A-Za-z]{3}-\d{2}(?!\d)"
)
_NUMERIC_DATE = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}(?!\d)")
_EXTRA_DATE_FORMATS = ("%d-%b-%y",)  # formats pandas cannot infer by itself


class ValueHint(str):
    """A coerce_series hint: equal to the plain string ('currency', 'percent'), so callers keep
    comparing and storing it as a str. A currency hint also carries .currency, the ISO code of the
    one symbol its values use (None when they mix symbols); read it with currency_code()."""

    currency: Optional[str] = None


def currency_code(hint: Optional[str]) -> Optional[str]:
    """ISO code ('USD') carried by a coerce_series currency hint; None for any other hint."""
    return getattr(hint, "currency", None) if hint == "currency" else None


def _currency_hint(marked: pd.Series) -> ValueHint:
    """'currency' hint for the values that carried a currency symbol, with the code when they all use one."""
    hint = ValueHint("currency")
    symbols = set(marked.str.findall(_CURRENCY_SYMBOL).explode().dropna())
    if len(symbols) == 1:
        hint.currency = _CURRENCY_CODES[symbols.pop()]
    return hint


def _strip_parens(t: str) -> tuple[bool, str]:
    if t.startswith("(") and t.endswith(")"):
        return True, t[1:-1].strip()
    return False, t


def parse_number(text: str) -> tuple[Optional[float], Optional[str]]:
    """Parse '1,250', '$1.2k', '(300)', '12%'. Returns (value, hint) or (None, None)."""
    t = text.strip()
    if not t:
        return None, None
    negative, t = _strip_parens(t)
    hint = None
    if t[:1] in _CURRENCY:
        hint, t = "currency", t[1:].strip()
    elif t[:2] in ("-$", "-€", "-£", "-₹", "-¥"):
        hint, t, negative = "currency", t[2:].strip(), True
    elif t[-1:] in _CURRENCY:
        hint, t = "currency", t[:-1].strip()
    if not negative:  # accounting negative after the symbol: '$(300)'
        negative, t = _strip_parens(t)
    multiplier = 1.0
    if t.endswith("%"):
        hint, t = "percent", t[:-1].strip()
    elif t[-1:] in ("n", "N") and t[-2:].lower() in ("bn", "mn"):
        multiplier, t = (1e9 if t[-2:].lower() == "bn" else 1e6), t[:-2]
    elif t[-1:] in ("k", "K"):
        multiplier, t = 1e3, t[:-1]
    elif t[-1:] == "M" or (t[-1:] == "m" and hint == "currency"):  # bare 'm' may be metres
        multiplier, t = 1e6, t[:-1]
    elif t[-1:] in ("b", "B"):
        multiplier, t = 1e9, t[:-1]
    t = t.replace(" ", "")
    if "," in t:
        if not _GROUPED_NUMBER.fullmatch(t):
            return None, None
        t = t.replace(",", "")
    elif not _PLAIN_NUMBER.fullmatch(t):
        return None, None
    value = float(t) * multiplier
    if not math.isfinite(value):
        return None, None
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
    """Return (typed series, value hint). Hint is 'currency' or 'percent' when most values carry it;
    a currency hint is a ValueHint whose ISO code currency_code() reads."""
    if pd.api.types.is_bool_dtype(series) or pd.api.types.is_datetime64_any_dtype(series):
        return series, None
    if pd.api.types.is_integer_dtype(series):
        try:
            return series.astype("Int64"), None
        except (OverflowError, TypeError, ValueError):  # uint64 beyond int64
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

    # Numbers (but not codes with leading zeros like '02134', nor long IDs)
    if not present.str.fullmatch(_CODE_LIKE).any():
        parsed = _parse_numbers(present)
        if parsed is not None:
            values = parsed.map(lambda p: p[0])
            ok = values.notna()
            hints = parsed[ok].map(lambda p: p[1])
            hint = None
            for candidate in ("currency", "percent"):
                if (hints == candidate).mean() >= 0.5:
                    hint = candidate
            if hint == "currency":
                hint = _currency_hint(present[hints.index[hints == "currency"]])
            numbers = pd.Series(float("nan"), index=text.index, dtype=float)
            numbers.loc[values[ok].index] = values[ok].astype(float)
            return _maybe_integer(numbers), hint

    # Dates
    if present.str.contains(_DATE_LIKE).mean() >= THRESHOLD:
        dates = _parse_dates(present)
        if dates is not None and dates.notna().sum() / n >= THRESHOLD:
            return dates.reindex(text.index), None

    return text, None


def _parse_numbers(present: pd.Series) -> Optional[pd.Series]:
    """parse_number over all values, or None when fewer than THRESHOLD parse.

    Stops at the first failure past the limit, so text and date columns are rejected fast.
    """
    n = len(present)
    out, fails = [], 0
    for v in present:
        p = parse_number(v)
        if p[0] is None:
            fails += 1
            if (n - fails) / n < THRESHOLD:
                return None
        out.append(p)
    return pd.Series(out, index=present.index, dtype=object)


def _day_first(values) -> bool:
    """True when the a/b/yyyy values only make sense as day/month."""
    first_big = second_big = False
    for v in values:
        m = _NUMERIC_DATE.match(v)
        if m:
            first_big = first_big or int(m[1]) > 12
            second_big = second_big or int(m[2]) > 12
    return first_big and not second_big


def _parse_dates(present: pd.Series) -> Optional[pd.Series]:
    """Parse to tz-naive datetimes (tz-aware values become UTC). None if parsing fails."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            if not _day_first(present.unique()):
                return _to_naive(present, dayfirst=False)
            numeric = present.str.match(_NUMERIC_DATE).to_numpy(dtype=bool)
            # dayfirst=True misreads ISO dates as year-day-month, so apply it only to a/b/yyyy values.
            dates = pd.Series(pd.NaT, index=present.index, dtype="datetime64[us]")
            dates[numeric] = _to_naive(present[numeric], dayfirst=True).to_numpy()
            if not numeric.all():
                dates[~numeric] = _to_naive(present[~numeric], dayfirst=False).to_numpy()
            return dates
    except (ValueError, TypeError, OverflowError):
        return None


def _to_naive(values: pd.Series, dayfirst: bool) -> pd.Series:
    # One inferred format is fast; slow per-value 'mixed' parsing only for the rows it misses.
    first = values.iloc[0]
    fmt = None
    if guess_datetime_format(first, dayfirst=dayfirst) is None:
        for candidate in _EXTRA_DATE_FORMATS:
            try:
                datetime.strptime(first, candidate)
                fmt = candidate
                break
            except ValueError:
                pass
    dates = pd.to_datetime(values, errors="coerce", dayfirst=dayfirst, utc=True, format=fmt)
    failed = dates.isna()
    if failed.mean() > 1 - THRESHOLD:
        retry = pd.to_datetime(values[failed], errors="coerce", dayfirst=dayfirst, utc=True, format="mixed")
        dates = dates.copy()
        dates[failed.to_numpy()] = retry.to_numpy()
    return dates.dt.tz_convert(None)


def _maybe_integer(numbers: pd.Series) -> pd.Series:
    present = numbers.dropna()
    if not present.empty and (present % 1 == 0).all() and present.abs().max() < 2**53:
        return numbers.astype("Int64")
    return numbers
