"""Run a dashboard plan in DuckDB and shape the results for the frontend."""
from __future__ import annotations

import logging
from typing import Any

import duckdb

from .db import QueryTimeout, quote, run_query
from .models import DatasetProfile
from .plan import ChartSpec, DashboardPlan, KpiSpec, _pretty
from .query import Filter, Query, QueryError, compile_query, describe_query, resolve_column

log = logging.getLogger(__name__)
_ADDITIVE = {"sum", "count", "count_distinct"}
MAX_SERIES = 6
PIE_SLICES = 8


def infer_format(q: Query, profile: DatasetProfile) -> str:
    m = q.measures[0]
    if m.agg in ("count", "count_distinct", "ratio") or not m.column:
        return "number"
    try:
        _, col = resolve_column(m.column, profile, q.base)
    except QueryError:
        return "number"
    return {"currency": "currency", "percent": "percent"}.get(col.hint or "", "number")


def _scale(q: Query, fmt: str) -> float:
    """Ratios are fractions (0.04); shown as percent they must be 0-100 (4)."""
    return 100.0 if fmt == "percent" and q.measures[0].agg == "ratio" else 1.0


def _scaled(value: Any, factor: float) -> Any:
    return value * factor if isinstance(value, (int, float)) and not isinstance(value, bool) else value


def _applied(filters, compiled) -> bool:
    return bool(filters) and len(compiled.skipped_filters) < len(filters)


def _kpi(con, profile: DatasetProfile, k: KpiSpec, filters: list[Filter]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "label": k.label,
        "format": k.format or infer_format(k.query, profile),
        "description": describe_query(k.query, profile),
        "value": None,
        "trend": None,
        "filtered": False,
    }
    try:
        compiled = compile_query(k.query, profile, filters)
        _, rows, _ = run_query(con, compiled.sql, compiled.params, max_rows=1)
        factor = _scale(k.query, out["format"])
        out["value"] = _scaled(rows[0][0], factor) if rows else None
        out["filtered"] = _applied(filters, compiled)
        if k.trend:
            tq = k.query.model_copy(update={"group_by": [k.trend], "sort": None, "limit": None})
            tc = compile_query(tq, profile, filters)
            _, trows, _ = run_query(con, tc.sql, tc.params, max_rows=1000)
            points = [r for r in trows if r[0] is not None and r[1] is not None]
            if len(points) >= 2:
                (prev_period, prev), (period, latest) = points[-2][:2], points[-1][:2]
                change = None if not prev else round((latest - prev) / abs(prev) * 100, 1)
                out["trend"] = {"grain": k.trend.grain, "period": period, "latest": _scaled(latest, factor), "previous_period": prev_period, "previous": _scaled(prev, factor), "change_pct": change}
    except (QueryError, QueryTimeout, duckdb.Error) as e:
        log.warning("KPI %r failed: %s", k.label, e)
        out["error"] = "Could not calculate this KPI."
    return out


def _label(v: Any) -> Any:
    return "(blank)" if v is None else v


def _pivot(records: list[dict], x: str, series_col: str, measure: str, additive: bool) -> dict[str, Any]:
    totals: dict[Any, float] = {}
    for r in records:
        totals[_label(r[series_col])] = totals.get(_label(r[series_col]), 0) + abs(r[measure] or 0)
    top = [s for s, _ in sorted(totals.items(), key=lambda kv: kv[1], reverse=True)[:MAX_SERIES]]
    has_other = additive and len(totals) > MAX_SERIES
    rows: dict[Any, dict[str, Any]] = {}
    for r in records:
        xv, sv, val = _label(r[x]), _label(r[series_col]), r[measure]
        row = rows.setdefault(xv, {x: xv})
        key = str(sv) if sv in top else ("Other" if has_other else None)
        if key is not None:
            row[key] = (row.get(key) or 0) + (val or 0) if key == "Other" else val
    series = [str(s) for s in top] + (["Other"] if has_other else [])
    return {"x": x, "series": series, "rows": list(rows.values())}


def _pie_rows(records: list[dict], x: str, measure: str, additive: bool) -> list[dict]:
    records = sorted(records, key=lambda r: r[measure] or 0, reverse=True)
    for r in records:
        r[x] = _label(r[x])
    if len(records) <= PIE_SLICES:
        return records
    if not additive:
        return records[:PIE_SLICES]
    head, tail = records[: PIE_SLICES - 1], records[PIE_SLICES - 1 :]
    return head + [{x: "Other", measure: sum(r[measure] or 0 for r in tail)}]


def _chart(con, profile: DatasetProfile, c: ChartSpec, filters: list[Filter]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "title": c.title,
        "type": c.type,
        "format": c.format or infer_format(c.query, profile),
        "description": describe_query(c.query, profile),
        "x": None,
        "series": [],
        "rows": [],
        "filtered": False,
    }
    try:
        compiled = compile_query(c.query, profile, filters)
        cols, rows, _ = run_query(con, compiled.sql, compiled.params, max_rows=1000)
        out["filtered"] = _applied(filters, compiled)
        records = [dict(zip(cols, r)) for r in rows]
        factor = _scale(c.query, out["format"])
        if factor != 1.0:
            for r in records:
                for m in compiled.measures:
                    r[m] = _scaled(r[m], factor)
        groups, measures = compiled.groups, compiled.measures
        additive = c.query.measures[0].agg in _ADDITIVE
        if c.type == "table":
            out.update(columns=cols, series=measures, rows=records)
        elif c.type == "stacked_bar" or (c.type == "line" and len(groups) == 2):
            out.update(_pivot(records, groups[0], groups[1], measures[0], additive))
        elif c.type == "pie":
            out.update(x=groups[0], series=[measures[0]], rows=_pie_rows(records, groups[0], measures[0], additive))
        else:
            for r in records:
                r[groups[0]] = _label(r[groups[0]])
            out.update(x=groups[0], series=measures, rows=records)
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
