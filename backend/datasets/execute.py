"""Run a dashboard plan in DuckDB and shape the results for the frontend."""
from __future__ import annotations

import logging
from typing import Any, Optional

import duckdb
import pandas as pd

from .db import QueryTimeout, quote, run_query
from .models import DatasetProfile
from .plan import CHART_LIMITS, MAX_LINE_PERIODS, ChartSpec, DashboardPlan, KpiSpec, _pretty, infer_format, measure_formats
from .query import Compiled, Filter, GroupBy, Measure, Query, QueryError, Sort, compile_query, describe_query, resolve_column

log = logging.getLogger(__name__)
_ADDITIVE = {"sum", "count"}  # parts add up to the whole, so the rest can be folded into "Other" (not count_distinct)
_MONEY = {"sum", "avg", "min", "max"}  # aggregates that keep a currency column's unit
MAX_SERIES = 6
PIE_SLICES = 8
MAX_BARS = 12  # x categories of a stacked bar (top by total)
MAX_BAR_PERIODS = 36  # date x of a stacked bar (most recent)
_STEP = {"day": pd.DateOffset(days=1), "week": pd.DateOffset(weeks=1), "month": pd.DateOffset(months=1), "quarter": pd.DateOffset(months=3), "year": pd.DateOffset(years=1)}


def currency_of(q: Query, profile: DatasetProfile, fmt: str, formats: Optional[list[str]] = None) -> Optional[str]:
    """ISO code of the money a currency-format result is in: every measure a sum/avg/min/max of a
    currency column whose values used the same symbol. None for counts, ratios and unknown codes.
    With formats (one per measure, a table mixing units), only its currency columns count."""
    measures = q.measures
    if formats is not None:
        measures = [m for m, f in zip(q.measures, formats) if f == "currency"]
    elif fmt != "currency":
        return None
    if not measures:
        return None
    codes = set()
    for m in measures:
        if m.agg not in _MONEY or not m.column:
            return None
        try:
            _, col = resolve_column(m.column, profile, q.base)
        except QueryError:
            return None
        if col.hint != "currency" or not col.currency:
            return None
        codes.add(col.currency)
    return codes.pop() if len(codes) == 1 else None


def _with_currency(out: dict[str, Any], q: Query, profile: DatasetProfile, formats: Optional[list[str]] = None) -> None:
    code = currency_of(q, profile, out["format"], formats)
    if code:
        out["currency"] = code


def _scale(m: Measure, base: str, fmt: str, profile: DatasetProfile) -> float:
    """Fractions shown as percent must be 0-100 (0.04 -> 4): a ratio, the share of yeses of a yes/no
    column, or the avg/min/max of a percent column whose values are all within 0-1."""
    if fmt != "percent":
        return 1.0
    if m.agg == "ratio":
        return 100.0
    if m.agg not in ("avg", "min", "max") or not m.column:
        return 1.0
    try:
        _, col = resolve_column(m.column, profile, base)
    except QueryError:
        return 1.0
    if col.dtype == "boolean":
        return 100.0
    lo, hi = col.min, col.max
    fraction = isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and 0 <= lo and hi <= 1
    return 100.0 if col.hint == "percent" and fraction else 1.0


def _scaled(value: Any, factor: float) -> Any:
    if factor == 1 or isinstance(value, bool) or not isinstance(value, (int, float)):
        return value
    return value * factor


def _filter_state(filters: list[Filter], compiled: Compiled) -> dict[str, Any]:
    """filtered: every active filter applied. skipped_filters: columns of the ones that couldn't."""
    skipped = list(dict.fromkeys(f.column for f in compiled.skipped_filters))
    return {"filtered": bool(filters) and not skipped, "skipped_filters": skipped}


def _unlimited(q: Query, profile: DatasetProfile, filters: list[Filter]) -> tuple[str, Compiled]:
    """SQL for the full aggregated result of q (no row limit), to fold in an outer query."""
    compiled = compile_query(q, profile, filters, unlimited=True)
    return compiled.sql, compiled


def _max_gap_days(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter], start: pd.Timestamp, end: pd.Timestamp) -> Optional[int]:
    """Longest run of days between consecutive dates with data in [start, end); None if fewer than two."""
    col = k.trend.column
    days = k.query.model_copy(update={"measures": [Measure(agg="count", as_="n")], "group_by": [GroupBy(column=col, grain="day")], "sort": None, "limit": None})
    window = [Filter(column=col, op=">=", value=[start.isoformat()]), Filter(column=col, op="<", value=[end.isoformat()])]
    body, compiled = _unlimited(days, profile, [*filters, *window])
    d = quote(compiled.groups[0])
    sql = f"SELECT max(date_diff('day', _prev, _d)) FROM (SELECT {d} AS _d, lag({d}) OVER (ORDER BY {d}) AS _prev FROM ({body}) AS r) AS g"
    _, rows, _ = run_query(con, sql, compiled.params, max_rows=1)
    return rows[0][0] if rows and rows[0][0] is not None else None


def _latest_complete(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter], rows: list, step: pd.DateOffset) -> bool:
    """Is the latest period over, judged by how the data's dates are spaced?

    Complete when the data reaches the period's last day; or, when the next date at the data's
    usual spacing (the longest gap in the previous period, or how early that period's data
    stopped) would fall in the next period: weekday-only data ending on a Friday, Monday-Saturday
    data at week grain. With one date per period (monthly snapshots dated the 1st, a weekly
    Friday figure) it is complete when that date is as far into its period as the previous one.
    Otherwise a month that is half over would show as a false drop.
    """
    start, last = pd.Timestamp(rows[0][0]), pd.Timestamp(rows[0][2]).normalize()
    prev_start, prev_last = pd.Timestamp(rows[1][0]), pd.Timestamp(rows[1][2]).normalize()
    end, prev_end = start + step, prev_start + step  # first day of the following period
    if last >= end - pd.Timedelta(days=1):
        return True
    gap = _max_gap_days(con, profile, k, filters, prev_start, prev_end)
    if gap is None:
        return last - start >= prev_last - prev_start
    return (end - last).days <= max(gap, (prev_end - prev_last).days)


def _trend(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter], factor: float, fmt: str) -> Optional[dict[str, Any]]:
    """Latest complete period vs the one before it (see _latest_complete), under the same filters.

    When the latest period is not over yet, the two most recent complete periods are compared
    instead. A change is shown only for adjacent periods.
    """
    grain = k.trend.grain or "month"
    step = _STEP[grain]
    last = Measure(agg="max", column=k.trend.column, as_="last_date")
    tq = k.query.model_copy(update={"measures": [k.query.measures[0], last], "group_by": [k.trend], "sort": Sort(by=k.trend.column, dir="desc"), "limit": 3})
    tc = compile_query(tq, profile, filters)
    _, rows, _ = run_query(con, tc.sql, tc.params, max_rows=3)
    rows = [r for r in rows if r[0] is not None]
    if len(rows) < 2:
        return None
    if not _latest_complete(con, profile, k, filters, rows, step):
        rows = rows[1:]
    if len(rows) < 2 or rows[0][1] is None:
        return None
    (period, latest, _), (prev_period, prev, _) = rows[0], rows[1]
    if prev is None or pd.Timestamp(prev_period) + step != pd.Timestamp(period):
        prev_period, prev = None, None
    latest, prev = _scaled(latest, factor), _scaled(prev, factor)
    out = {"grain": grain, "period": period, "latest": latest, "previous_period": prev_period, "previous": prev,
           "change_pct": round((latest - prev) / abs(prev) * 100, 1) if prev else None}
    if fmt == "percent":
        out["change_points"] = round(latest - prev, 2) if prev is not None else None  # percentage points
    return out


def _kpi(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "label": k.label,
        "format": k.format or infer_format(k.query, profile),
        "description": describe_query(k.query, profile),
        "value": None,
        "trend": None,
        "filtered": False,
        "skipped_filters": [],
    }
    _with_currency(out, k.query, profile)
    try:
        compiled = compile_query(k.query, profile, filters)
        _, rows, _ = run_query(con, compiled.sql, compiled.params, max_rows=1)
        factor = _scale(k.query.measures[0], k.query.base, out["format"], profile)
        out["value"] = _scaled(rows[0][0], factor) if rows else None
        out.update(_filter_state(filters, compiled))
    except (QueryError, QueryTimeout, duckdb.Error) as e:
        log.warning("KPI %r failed: %s", k.label, e)
        out["error"] = "Could not calculate this KPI."
        return out
    if k.trend:
        try:
            out["trend"] = _trend(con, profile, k, filters, factor, out["format"])
        except (QueryError, QueryTimeout, duckdb.Error) as e:  # the value still stands without its trend
            log.warning("KPI %r trend failed: %s", k.label, e)
    return out


def _label(v: Any) -> Any:
    return "(blank)" if v is None else v


def _plus(a: Any, b: Any) -> Any:
    if a is None or b is None:
        return b if a is None else a
    total = a + b
    return round(total, 10) if isinstance(total, float) else total


def _pivot(con, body: str, params: list, x: str, series_col: str, measure: str, *, recent: bool, x_cap: int, additive: bool, factor: float) -> dict[str, Any]:
    """Pivot the full aggregated result: x_cap x values (the most recent dates, or the top
    categories by total), the top MAX_SERIES series, and (additive measures only) the rest of
    each x folded into "Other", merged with a real "Other" series if there is one."""
    X, S, M = quote(x), quote(series_col), quote(measure)
    pick, show = ("_x DESC NULLS LAST", "_x ASC NULLS LAST") if recent else ("_w DESC NULLS LAST, _x", "_w DESC NULLS LAST, _x")
    sql = f"""WITH r AS ({body}),
xw AS (SELECT {X} AS _x, sum(abs({M})) AS _w FROM r GROUP BY 1),
xp AS (SELECT * FROM xw ORDER BY {pick} LIMIT {int(x_cap)}),
xs AS (SELECT _x, row_number() OVER (ORDER BY {show}) AS _xr FROM xp),
rx AS (SELECT r.*, xs._xr FROM r JOIN xs ON r.{X} IS NOT DISTINCT FROM xs._x),
sw AS (SELECT {S} AS _s, sum(abs({M})) AS _w FROM rx GROUP BY 1),
ss AS (SELECT _s, row_number() OVER (ORDER BY _w DESC NULLS LAST, _s) AS _sr FROM sw QUALIFY _sr <= {MAX_SERIES}),
p AS (SELECT rx.{X}, rx.{S}, ss._sr, rx._xr, rx.{M} FROM rx JOIN ss ON rx.{S} IS NOT DISTINCT FROM ss._s"""
    if additive:
        sql += f"""
UNION ALL SELECT rx.{X}, NULL, NULL, rx._xr, sum(rx.{M}) FROM rx LEFT JOIN ss ON rx.{S} IS NOT DISTINCT FROM ss._s
WHERE ss._sr IS NULL GROUP BY rx.{X}, rx._xr"""
    sql += ")\nSELECT p.*, (SELECT count(*) FROM xw), (SELECT count(*) FROM sw) FROM p ORDER BY 4, 3 NULLS LAST"
    _, result, _ = run_query(con, sql, params, max_rows=x_cap * (MAX_SERIES + 1))
    rows: dict[int, dict[str, Any]] = {}
    ranked: dict[int, str] = {}
    truncated = False
    for xv, sv, rank, xr, val, n_x, n_series in result:
        key = "Other" if rank is None else str(_label(sv))
        row = rows.setdefault(xr, {x: _label(xv)})
        val = _scaled(val, factor)
        row[key] = _plus(row[key], val) if key == "Other" and key in row else val
        if rank is not None:
            ranked[rank] = key
        truncated = n_x > x_cap or (not additive and n_series > MAX_SERIES)
    has_other = any("Other" in r for r in rows.values()) and "Other" not in ranked.values()
    series = [ranked[i] for i in sorted(ranked)] + (["Other"] if has_other else [])
    out = {"x": x, "series": series, "rows": [rows[i] for i in sorted(rows)]}
    if truncated:
        out["truncated"] = True
    return out


def _pie(con, body: str, params: list, x: str, measure: str, additive: bool) -> tuple[list[dict], bool]:
    """(slices, truncated): the top slices plus "Other" for the rest, so the slices add up to the
    true total. A real "Other" value goes into that one "Other" slice. Measures that don't add up
    (stored count_distinct pies) show the top slices only, flagged as truncated."""
    sql = f"""SELECT r.*, count(*) OVER () AS _n, sum({quote(measure)}) OVER () AS _total
FROM ({body}) AS r ORDER BY {quote(measure)} DESC NULLS LAST LIMIT {PIE_SLICES}"""
    cols, result, _ = run_query(con, sql, params, max_rows=PIE_SLICES)
    records = [dict(zip(cols[:-2], r[:-2])) | {x: _label(r[cols.index(x)])} for r in result]
    n, total = (result[0][-2], result[0][-1]) if result else (0, 0)
    if n <= PIE_SLICES:
        return records, False
    if not additive:
        return records[:PIE_SLICES], True
    head = [r for r in records if r[x] != "Other"][: PIE_SLICES - 1]
    other = (total or 0) - sum(r[measure] or 0 for r in head)
    return head + [{x: "Other", measure: round(other, 10) if isinstance(other, float) else other}], False


def _recent_first(q: Query) -> Query:
    """Same query, newest periods first, so a row limit keeps the most recent ones."""
    return q.model_copy(update={"sort": Sort(by=q.group_by[0].column, dir="desc")})


def _chart(con, profile: DatasetProfile, c: ChartSpec, filters: list[Filter]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "title": c.title,
        "type": c.type,
        "format": c.format or infer_format(c.query, profile),
        "description": describe_query(c.query, profile),
        "x": None,
        "series": [],
        "rows": [],
        "pivoted": False,
        "filtered": False,
        "skipped_filters": [],
    }
    q = c.query
    # One format per measure: the chart's own, except in a table that mixes units (revenue and units).
    try:
        formats = measure_formats(c.format, q, profile, c.type)
    except QueryError:
        formats = [out["format"]] * len(q.measures)
    _with_currency(out, q, profile, formats if c.type == "table" else None)
    dated = bool(q.group_by and q.group_by[0].grain)
    if dated:
        out["x_grain"] = q.group_by[0].grain  # as validated: after any coarsening
    try:
        factors = [_scale(m, q.base, f, profile) for m, f in zip(q.measures, formats)]
        additive = q.measures[0].agg in _ADDITIVE
        if c.type == "stacked_bar" or (c.type == "line" and len(q.group_by) == 2):
            body, compiled = _unlimited(q.model_copy(update={"sort": None}), profile, filters)
            groups, measures = compiled.groups, compiled.measures
            cap = MAX_LINE_PERIODS if c.type == "line" else MAX_BAR_PERIODS if dated else MAX_BARS
            out.update(_pivot(con, body, compiled.params, groups[0], groups[1], measures[0], recent=dated, x_cap=cap, additive=additive, factor=factors[0]))
            out.update(pivoted=True, series_by=q.group_by[1].column)  # series are values of this column
        elif c.type == "pie":
            body, compiled = _unlimited(q.model_copy(update={"sort": None}), profile, filters)
            groups, measures = compiled.groups, compiled.measures
            slices, cut = _pie(con, body, compiled.params, groups[0], measures[0], additive)
            out.update(x=groups[0], series=[measures[0]], rows=slices)
            if cut:
                out["truncated"] = True
        else:
            # Lines (and date bars without their own sort) show the most recent periods, oldest first.
            recent = dated and (c.type == "line" or (c.type == "bar" and q.sort is None))
            limit = MAX_LINE_PERIODS if c.type == "line" else q.limit
            probe = q.model_copy(update={"limit": limit + 1}) if limit else q  # one more row: were rows cut?
            run = _recent_first(probe) if recent else probe
            compiled = compile_query(run, profile, filters)
            cols, rows, more = run_query(con, compiled.sql, compiled.params, max_rows=1000)
            cut = more or (limit is not None and len(rows) > limit)
            rows = rows[:limit] if limit else rows  # newest first when recent: the oldest extra goes
            cap = MAX_LINE_PERIODS if c.type == "line" else CHART_LIMITS.get(c.type)
            if cut and (limit is None or cap is None or limit >= cap):  # cut by the cap, not a chosen top N
                out["truncated"] = True
            records = [dict(zip(cols, r)) for r in rows]
            if recent:
                records.reverse()
                records.sort(key=lambda r: r[compiled.groups[0]] is None)  # blank dates last, as before
            for r in records:
                for name, factor in zip(compiled.measures, factors):
                    r[name] = _scaled(r[name], factor)
            groups, measures = compiled.groups, compiled.measures
            if c.type == "table":
                out.update(columns=cols, series=measures, rows=records, formats=dict(zip(measures, formats)))
            else:
                for r in records:
                    r[groups[0]] = _label(r[groups[0]])
                out.update(x=groups[0], series=measures, rows=records)
        out.update(_filter_state(filters, compiled))
    except (QueryError, QueryTimeout, duckdb.Error) as e:
        log.warning("Chart %r failed: %s", c.title, e)
        out["error"] = "Could not calculate this chart."
    return out


def execute_dashboard(con, profile: DatasetProfile, plan: DashboardPlan, filters: list[Filter] | tuple = ()) -> dict[str, Any]:
    filters = list(filters)
    return {
        "kpis": [_kpi(con, profile, k, filters) for k in plan.kpis],
        "charts": [_chart(con, profile, c, filters) for c in plan.charts],
    }


def filter_options(con, profile: DatasetProfile, plan: DashboardPlan) -> list[dict[str, Any]]:
    """Dropdown values (top 100) for dimension filters, min/max for date filters."""
    options = []
    for ref in plan.filters:
        try:
            table, col = resolve_column(ref, profile)
            if col.dtype == "date":
                _, rows, _ = run_query(con, f"SELECT min({quote(col.name)}), max({quote(col.name)}) FROM {quote(table)}")
                options.append({"column": ref, "label": _pretty(col.label), "kind": "date", "min": rows[0][0], "max": rows[0][1]})
            else:
                sql = f"SELECT {quote(col.name)} FROM {quote(table)} WHERE {quote(col.name)} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 100"
                _, rows, _ = run_query(con, sql)
                options.append({"column": ref, "label": _pretty(col.label), "kind": "dimension", "options": [str(r[0]) for r in rows]})
        except (QueryError, QueryTimeout, duckdb.Error) as e:
            log.warning("Filter %r skipped: %s", ref, e)
    return options
