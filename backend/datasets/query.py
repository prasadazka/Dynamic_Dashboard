"""Structured queries: validated against the dataset profile and compiled to DuckDB SQL.

Joins are added automatically, following only many-to-one links outward from
the query's base table, so totals are never inflated by duplicated rows.
"""
from __future__ import annotations

import re
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from .db import quote
from .models import ColumnProfile, DatasetProfile, Link

MAX_LIMIT = 1000
Grain = Literal["day", "week", "month", "quarter", "year"]
SimpleAgg = Literal["sum", "avg", "count", "count_distinct", "min", "max"]


class QueryError(Exception):
    pass


class SimpleMeasure(BaseModel):
    agg: SimpleAgg
    column: Optional[str] = None


class Measure(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    agg: Literal["sum", "avg", "count", "count_distinct", "min", "max", "ratio"]
    column: Optional[str] = None
    numerator: Optional[SimpleMeasure] = None
    denominator: Optional[SimpleMeasure] = None
    as_: Optional[str] = Field(default=None, alias="as")


class GroupBy(BaseModel):
    column: str
    grain: Optional[Grain] = None


class Filter(BaseModel):
    column: str
    op: Literal["=", "!=", ">", ">=", "<", "<=", "in", "between"]
    value: list[Any]


class Sort(BaseModel):
    by: str
    dir: Literal["asc", "desc"] = "desc"


class Query(BaseModel):
    base: str
    measures: list[Measure] = Field(min_length=1)
    group_by: list[GroupBy] = []
    filters: list[Filter] = []
    sort: Optional[Sort] = None
    limit: Optional[int] = None


@dataclass
class Compiled:
    sql: str
    params: list[Any]
    groups: list[str]  # output column names of the group_by expressions
    measures: list[str]  # output column names of the measures
    skipped_filters: list[Filter] = field(default_factory=list)


def resolve_column(ref: str, profile: DatasetProfile, default_table: Optional[str] = None) -> tuple[str, ColumnProfile]:
    """'orders.total_amount' -> ('orders', ColumnProfile). Bare names use default_table."""
    if "." in ref:
        table_name, column_name = ref.split(".", 1)
    elif default_table:
        table_name, column_name = default_table, ref
    else:
        raise QueryError(f"Column '{ref}' must be written as table.column.")
    table = profile.table(table_name)
    if table is None:
        raise QueryError(f"Unknown table '{table_name}'.")
    column = table.column(column_name)
    if column is None:
        raise QueryError(f"Unknown column '{ref}'.")
    return table_name, column


class _Joins:
    def __init__(self, profile: DatasetProfile, base: str):
        self.profile = profile
        self.base = base
        self.aliases = {base: "t0"}
        self.joins: list[str] = []
        self.adjacency: dict[str, list[Link]] = {}
        for link in profile.links:
            self.adjacency.setdefault(link.from_table, []).append(link)

    def resolve(self, ref: str) -> tuple[str, ColumnProfile]:
        table_name, column = resolve_column(ref, self.profile, self.base)
        return self._alias(table_name), column

    def _alias(self, table_name: str) -> str:
        if table_name in self.aliases:
            return self.aliases[table_name]
        path = self._path(table_name)
        if path is None:
            raise QueryError(f"Table '{table_name}' is not linked to '{self.base}'.")
        for link in path:
            if link.to_table not in self.aliases:
                alias = f"t{len(self.aliases)}"
                self.aliases[link.to_table] = alias
                self.joins.append(
                    f"LEFT JOIN {quote(link.to_table)} AS {alias} "
                    f"ON {self.aliases[link.from_table]}.{quote(link.from_column)} = {alias}.{quote(link.to_column)}"
                )
        return self.aliases[table_name]

    def _path(self, target: str) -> Optional[list[Link]]:
        parents: dict[str, Optional[Link]] = {self.base: None}
        queue = deque([self.base])
        while queue:
            current = queue.popleft()
            if current == target:
                path, node = [], target
                while parents[node] is not None:
                    path.append(parents[node])
                    node = parents[node].from_table
                return list(reversed(path))
            for link in self.adjacency.get(current, []):
                if link.to_table not in parents:
                    parents[link.to_table] = link
                    queue.append(link.to_table)
        return None

    def from_sql(self) -> str:
        return " ".join([f"{quote(self.base)} AS t0", *self.joins])


def _safe_alias(name: str) -> str:
    return re.sub(r"[^0-9a-zA-Z_]+", "_", name).strip("_") or "value"


def _unique(name: str, taken: list[str]) -> str:
    candidate, n = name, 2
    while candidate in taken:
        candidate, n = f"{name}_{n}", n + 1
    return candidate


def default_measure_name(m: Measure) -> str:
    if m.agg == "ratio":
        return "ratio"
    if not m.column:
        return "count"
    return f"{m.agg}_{m.column.split('.')[-1]}"


def _simple_sql(m: SimpleMeasure | Measure, joins: _Joins) -> str:
    if m.agg == "count" and not m.column:
        return "count(*)"
    if not m.column:
        raise QueryError(f"'{m.agg}' needs a column.")
    alias, col = joins.resolve(m.column)
    ref = f"{alias}.{quote(col.name)}"
    if m.agg in ("sum", "avg"):
        if col.dtype == "boolean":
            ref = f"CAST({ref} AS DOUBLE)"
        elif not col.is_numeric:
            raise QueryError(f"Can't {m.agg} '{m.column}' because it isn't numeric.")
    if m.agg in ("min", "max") and not (col.is_numeric or col.dtype == "date"):
        raise QueryError(f"Can't take the {m.agg} of '{m.column}'.")
    if m.agg == "count_distinct":
        return f"count(DISTINCT {ref})"
    return f"{m.agg}({ref})"


def _measure_sql(m: Measure, joins: _Joins) -> str:
    if m.agg == "ratio":
        if not (m.numerator and m.denominator):
            raise QueryError("A ratio needs a numerator and a denominator.")
        return f"({_simple_sql(m.numerator, joins)}) / NULLIF(({_simple_sql(m.denominator, joins)}), 0)"
    return _simple_sql(m, joins)


def _convert_value(value: Any, col: ColumnProfile) -> Any:
    if value is None:
        raise QueryError(f"Filter on '{col.label}' has an empty value.")
    try:
        if col.dtype == "number":
            return float(value)
        if col.dtype == "integer":
            return int(float(value))
    except (TypeError, ValueError):
        raise QueryError(f"'{value}' is not a number, but '{col.label}' is numeric.") from None
    if col.dtype == "boolean":
        return str(value).strip().lower() in ("true", "1", "yes", "y")
    return str(value)


def _filter_sql(f: Filter, joins: _Joins, params: list[Any]) -> str:
    alias, col = joins.resolve(f.column)  # resolve first: may raise before params change
    ref = f"{alias}.{quote(col.name)}"
    placeholder = "CAST(? AS TIMESTAMP)" if col.dtype == "date" else "?"
    values = [_convert_value(v, col) for v in f.value]
    if f.op == "in":
        if not values:
            raise QueryError("'in' needs at least one value.")
        params.extend(values)
        return f"{ref} IN ({', '.join([placeholder] * len(values))})"
    if f.op == "between":
        if len(values) != 2:
            raise QueryError("'between' needs exactly two values.")
        params.extend(values)
        return f"{ref} BETWEEN {placeholder} AND {placeholder}"
    if len(values) != 1:
        raise QueryError(f"'{f.op}' needs exactly one value.")
    params.append(values[0])
    return f"{ref} {f.op} {placeholder}"


def compile_query(q: Query, profile: DatasetProfile, extra_filters: list[Filter] | tuple = ()) -> Compiled:
    """Compile q to SQL. extra_filters (dashboard filters) are skipped when not reachable from q.base."""
    if profile.table(q.base) is None:
        raise QueryError(f"Unknown table '{q.base}'.")
    joins = _Joins(profile, q.base)
    select: list[str] = []
    groups: list[str] = []
    date_groups: list[str] = []
    sort_aliases: dict[str, str] = {}  # "table.column" or "column" -> output name, for sort.by
    for g in q.group_by:
        alias, col = joins.resolve(g.column)
        expr = f"{alias}.{quote(col.name)}"
        name = col.name
        if g.grain:
            if col.dtype != "date":
                raise QueryError(f"'{g.column}' is not a date, so it can't be grouped by {g.grain}.")
            expr = f"date_trunc('{g.grain}', {expr})"
            name = f"{col.name}_{g.grain}"
        name = _unique(name, groups)
        select.append(f"{expr} AS {quote(name)}")
        groups.append(name)
        sort_aliases.setdefault(g.column, name)
        sort_aliases.setdefault(col.name, name)
        if col.dtype == "date":
            date_groups.append(name)

    measures: list[str] = []
    for m in q.measures:
        expr = _measure_sql(m, joins)
        name = _unique(_safe_alias(m.as_ or default_measure_name(m)), groups + measures)
        select.append(f"{expr} AS {quote(name)}")
        measures.append(name)

    params: list[Any] = []
    where = [_filter_sql(f, joins, params) for f in q.filters]
    skipped: list[Filter] = []
    for f in extra_filters:
        try:
            where.append(_filter_sql(f, joins, params))
        except QueryError:
            skipped.append(f)

    sql = f"SELECT {', '.join(select)} FROM {joins.from_sql()}"
    if where:
        sql += " WHERE " + " AND ".join(f"({w})" for w in where)
    if groups:
        sql += " GROUP BY " + ", ".join(str(i + 1) for i in range(len(groups)))
    if q.sort:
        by = q.sort.by if q.sort.by in groups + measures else sort_aliases.get(q.sort.by)
        if by is None:
            raise QueryError(f"Can't sort by '{q.sort.by}'; choose one of {groups + measures}.")
        sql += f" ORDER BY {quote(by)} {q.sort.dir.upper()} NULLS LAST"
    elif date_groups:
        sql += f" ORDER BY {quote(date_groups[0])} ASC"
    elif groups:
        sql += f" ORDER BY {quote(measures[0])} DESC NULLS LAST"
    limit = min(q.limit or MAX_LIMIT, MAX_LIMIT)
    sql += f" LIMIT {int(limit)}"
    return Compiled(sql=sql, params=params, groups=groups, measures=measures, skipped_filters=skipped)


_AGG_WORDS = {
    "sum": "Total",
    "avg": "Average",
    "min": "Minimum",
    "max": "Maximum",
    "count": "Number of",
    "count_distinct": "Number of distinct",
}


def _label(ref: str, profile: DatasetProfile, base: str) -> str:
    try:
        return resolve_column(ref, profile, base)[1].label
    except QueryError:
        return ref


def _describe_simple(m: SimpleMeasure | Measure, profile: DatasetProfile, base: str) -> str:
    if m.agg == "count" and not m.column:
        table = profile.table(base)
        return f"Number of {table.label if table else base} rows"
    return f"{_AGG_WORDS[m.agg]} {_label(m.column or '', profile, base)}"


def describe_query(q: Query, profile: DatasetProfile) -> str:
    """Plain-English description, e.g. 'Total totalAmount, by region and month of orderDate'."""
    parts = []
    for m in q.measures:
        if m.agg == "ratio" and m.numerator and m.denominator:
            parts.append(f"{_describe_simple(m.numerator, profile, q.base)} ÷ {_describe_simple(m.denominator, profile, q.base)}")
        else:
            parts.append(_describe_simple(m, profile, q.base))
    text = " and ".join(parts)
    if q.group_by:
        groups = [
            f"{g.grain} of {_label(g.column, profile, q.base)}" if g.grain else _label(g.column, profile, q.base)
            for g in q.group_by
        ]
        text += ", by " + " and ".join(groups)
    if q.filters:
        conds = [f"{_label(f.column, profile, q.base)} {f.op} {', '.join(map(str, f.value))}" for f in q.filters]
        text += ", where " + "; ".join(conds)
    return text
