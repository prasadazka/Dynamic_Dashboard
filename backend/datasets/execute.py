"""Run a dashboard plan in DuckDB and shape the results for the frontend."""
from __future__ import annotations

import logging
from typing import Any, Optional

import duckdb
import pandas as pd

from .db import QueryTimeout, quote, run_query
from .models import DatasetProfile
from .plan import MAX_LINE_PERIODS, ChartSpec, DashboardPlan, KpiSpec, _pretty
from .query import Compiled, Filter, Measure, Query, QueryError, Sort, compile_query, describe_query, resolve_column

log = logging.getLogger(__name__)
_ADDITIVE = {"sum", "count", "count_distinct"}
_MONEY = {"sum", "avg", "min", "max"}  # aggregates that keep a currency column's unit
MAX_SERIES = 6
PIE_SLICES = 8
MAX_BARS = 12  # x categories of a stacked bar (top by total)
MAX_BAR_PERIODS = 36  # date x of a stacked bar (most recent)
_STEP = {"day": pd.DateOffset(days=1), "week": pd.DateOffset(weeks=1), "month": pd.DateOffset(months=1), "quarter": pd.DateOffset(months=3), "year": pd.DateOffset(years=1)}


def infer_format(q: Query, profile: DatasetProfile) -> str:
    m = q.measures[0]
    if m.agg in ("count", "count_distinct", "ratio") or not m.column:
        return "number"
    try:
        _, col = resolve_column(m.column, profile, q.base)
    except QueryError:
        return "number"
    return {"currency": "currency", "percent": "percent"}.get(col.hint or "", "number")


def currency_of(q: Query, profile: DatasetProfile, fmt: str) -> Optional[str]:
    """ISO code of the money a currency-format result is in: every measure a sum/avg/min/max of a
    currency column whose values used the same symbol. None for counts, ratios and unknown codes."""
    if fmt != "currency":
        return None
    codes = set()
    for m in q.measures:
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


def _with_currency(out: dict[str, Any], q: Query, profile: DatasetProfile) -> None:
    code = currency_of(q, profile, out["format"])
    if code:
        out["currency"] = code


def _scale(m: Measure, base: str, fmt: str, profile: DatasetProfile) -> float:
    """Fractions (a 0.04 ratio, or the avg of a 0-1 percent column) shown as percent must be 0-100 (4)."""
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


def _trend(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter], factor: float, fmt: str) -> Optional[dict[str, Any]]:
    """Latest complete period vs the one before it.

    The latest period counts as complete only if the data (under the same filters) reaches its
    last day; otherwise a month that is half over would show as a false drop, so the two most
    recent complete periods are compared instead. A change is shown only for adjacent periods.
    """
    grain = k.trend.grain or "month"
    step = _STEP[grain]
    last = Measure(agg="max", column=k.trend.column, as_="last_date")
    tq = k.query.model_copy(update={"measures": [k.query.measures[0], last], "group_by": [k.trend], "sort": Sort(by=k.trend.column, dir="desc"), "limit": 3})
    tc = compile_query(tq, profile, filters)
    _, rows, _ = run_query(con, tc.sql, tc.params, max_rows=3)
    rows = [r for r in rows if r[0] is not None]
    if not rows:
        return None
    start = pd.Timestamp(rows[0][0])
    if pd.Timestamp(rows[0][2]).normalize() < start + step - pd.Timedelta(days=1):
        rows = rows[1:]  # latest period not over yet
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
        if k.trend:
            out["trend"] = _trend(con, profile, k, filters, factor, out["format"])
    except (QueryError, QueryTimeout, duckdb.Error) as e:
        log.warning("KPI %r failed: %s", k.label, e)
        out["error"] = "Could not calculate this KPI."
    return out


def _label(v: Any) -> Any:
    return "(blank)" if v is None else v


def _pivot(con, body: str, params: list, x: str, series_col: str, measure: str, *, recent: bool, x_cap: int, additive: bool, factor: float) -> dict[str, Any]:
    """Pivot the full aggregated result: x_cap x values (the most recent dates, or the top
    categories by total), the top MAX_SERIES series, and the rest of each x folded into "Other"."""
    X, S, M = quote(x), quote(series_col), quote(measure)
    pick, show = ("_x DESC NULLS LAST", "_x ASC NULLS LAST") if recent else ("_w DESC NULLS LAST, _x", "_w DESC NULLS LAST, _x")
    sql = f"""WITH r AS ({body}),
xw AS (SELECT {X} AS _x, sum(abs({M})) AS _w FROM r GROUP BY 1),
xp AS (SELECT * FROM xw ORDER BY {pick} LIMIT {int(x_cap)}),
xs AS (SELECT _x, row_number() OVER (ORDER BY {show}) AS _xr FROM xp),
rx AS (SELECT r.*, xs._xr FROM r JOIN xs ON r.{X} IS NOT DISTINCT FROM xs._x),
sw AS (SELECT {S} AS _s, sum(abs({M})) AS _w FROM rx GROUP BY 1),
ss AS (SELECT _s, row_number() OVER (ORDER BY _w DESC NULLS LAST, _s) AS _sr FROM sw QUALIFY _sr <= {MAX_SERIES})
SELECT rx.{X}, rx.{S}, ss._sr, rx._xr, rx.{M} FROM rx JOIN ss ON rx.{S} IS NOT DISTINCT FROM ss._s"""
    if additive:
        sql += f"""
UNION ALL SELECT rx.{X}, NULL, NULL, rx._xr, sum(rx.{M}) FROM rx LEFT JOIN ss ON rx.{S} IS NOT DISTINCT FROM ss._s
WHERE ss._sr IS NULL GROUP BY rx.{X}, rx._xr"""
    sql += "\nORDER BY 4, 3 NULLS LAST"
    _, result, _ = run_query(con, sql, params, max_rows=x_cap * (MAX_SERIES + 1))
    rows: dict[int, dict[str, Any]] = {}
    ranked: dict[int, str] = {}
    for xv, sv, rank, xr, val in result:
        key = "Other" if rank is None else str(_label(sv))
        rows.setdefault(xr, {x: _label(xv)})[key] = _scaled(val, factor)
        if rank is not None:
            ranked[rank] = key
    has_other = any("Other" in r for r in rows.values()) and "Other" not in ranked.values()
    series = [ranked[i] for i in sorted(ranked)] + (["Other"] if has_other else [])
    return {"x": x, "series": series, "rows": [rows[i] for i in sorted(rows)]}


def _pie(con, body: str, params: list, x: str, measure: str, additive: bool) -> list[dict]:
    """Top slices plus "Other" for the rest, so the slices add up to the true total."""
    sql = f"""SELECT r.*, count(*) OVER () AS _n, sum({quote(measure)}) OVER () AS _total
FROM ({body}) AS r ORDER BY {quote(measure)} DESC NULLS LAST LIMIT {PIE_SLICES}"""
    cols, result, _ = run_query(con, sql, params, max_rows=PIE_SLICES)
    records = [dict(zip(cols[:-2], r[:-2])) | {x: _label(r[cols.index(x)])} for r in result]
    n, total = (result[0][-2], result[0][-1]) if result else (0, 0)
    if n <= PIE_SLICES:
        return records
    if not additive:
        return records[:PIE_SLICES]
    head = records[: PIE_SLICES - 1]
    other = (total or 0) - sum(r[measure] or 0 for r in head)
    return head + [{x: "Other", measure: round(other, 10) if isinstance(other, float) else other}]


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
    _with_currency(out, q, profile)
    dated = bool(q.group_by and q.group_by[0].grain)
    if dated and c.type != "table":
        out["x_grain"] = q.group_by[0].grain  # as validated: after any coarsening
    try:
        factors = [_scale(m, q.base, out["format"], profile) for m in q.measures]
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
            out.update(x=groups[0], series=[measures[0]], rows=_pie(con, body, compiled.params, groups[0], measures[0], additive))
        else:
            # Lines (and date bars without their own sort) show the most recent periods, oldest first.
            recent = dated and (c.type == "line" or (c.type == "bar" and q.sort is None))
            run = _recent_first(q.model_copy(update={"limit": MAX_LINE_PERIODS if c.type == "line" else q.limit})) if recent else q
            compiled = compile_query(run, profile, filters)
            cols, rows, _ = run_query(con, compiled.sql, compiled.params, max_rows=1000)
            records = [dict(zip(cols, r)) for r in rows]
            if recent:
                records.reverse()
                records.sort(key=lambda r: r[compiled.groups[0]] is None)  # blank dates last, as before
            for r in records:
                for name, factor in zip(compiled.measures, factors):
                    r[name] = _scaled(r[name], factor)
            groups, measures = compiled.groups, compiled.measures
            if c.type == "table":
                out.update(columns=cols, series=measures, rows=records)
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
