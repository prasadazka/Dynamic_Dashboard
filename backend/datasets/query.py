"""Structured queries: validated against the dataset profile and compiled to DuckDB SQL.

Joins are added automatically, following only many-to-one links outward from
the query's base table, so totals are never inflated by duplicated rows.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Literal, Optional

import pandas as pd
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
    limit: Optional[int] = Field(default=None, ge=1)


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


_TRUE = ("true", "1", "yes", "y", "t")
_FALSE = ("false", "0", "no", "n", "f")
_ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _number(value: Any, col: ColumnProfile) -> float | int:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise QueryError(f"'{value}' is not a number, but '{col.label}' is numeric.") from None
    if not math.isfinite(number):
        raise QueryError(f"'{value}' is not a finite number.")
    # Integer columns keep fractional values: quantity < 1.5 must not become < 1.
    if col.dtype == "integer" and number.is_integer() and abs(number) < 2**63:
        return int(number)
    return number


def _timestamp(value: Any, col: ColumnProfile) -> str:
    """ISO date or timestamp -> 'YYYY-MM-DD HH:MM:SS' for CAST(? AS TIMESTAMP)."""
    text = str(value).strip()
    try:
        if not re.match(r"\d{4}", text):  # pandas would also accept 'now', 'today', ...
            raise ValueError(text)
        ts = pd.Timestamp(text)
    except (TypeError, ValueError, OverflowError):
        ts = pd.NaT
    if pd.isna(ts):
        raise QueryError(f"'{value}' is not a date, but '{col.label}' is a date (use YYYY-MM-DD).")
    if ts.tzinfo is not None:
        ts = ts.tz_localize(None)
    return ts.isoformat(sep=" ")


def _date_only(value: Any) -> bool:
    if isinstance(value, dt.date) and not isinstance(value, dt.datetime):
        return True
    return isinstance(value, str) and _ISO_DATE.fullmatch(value.strip()) is not None


def _convert_value(value: Any, col: ColumnProfile) -> Any:
    if value is None:
        raise QueryError(f"Filter on '{col.label}' has an empty value.")
    if col.dtype in ("number", "integer"):
        return _number(value, col)
    if col.dtype == "date":
        return _timestamp(value, col)
    if col.dtype == "boolean":
        word = str(value).strip().lower()
        if word in _TRUE or word in _FALSE:
            return word in _TRUE
        raise QueryError(f"'{value}' is not true or false, but '{col.label}' is a yes/no column.")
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
        if col.dtype == "date" and _date_only(f.value[1]):
            # A date-only upper bound covers that whole day, even when the column holds times.
            params.extend(values)
            return f"{ref} >= {placeholder} AND {ref} < {placeholder} + INTERVAL 1 DAY"
        params.extend(values)
        return f"{ref} BETWEEN {placeholder} AND {placeholder}"
    if len(values) != 1:
        raise QueryError(f"'{f.op}' needs exactly one value.")
    params.append(values[0])
    return f"{ref} {f.op} {placeholder}"


def compile_query(q: Query, profile: DatasetProfile, extra_filters: list[Filter] | tuple = (), *, unlimited: bool = False) -> Compiled:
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
        if m.as_:
            sort_aliases.setdefault(m.as_, name)  # 'Total Revenue' -> 'Total_Revenue'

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
    if not unlimited:  # unlimited: the full result, for a caller that limits it in an outer query
        limit = min(q.limit or MAX_LIMIT, MAX_LIMIT)
        sql += f" LIMIT {int(limit)}"
    return Compiled(sql=sql, params=params, groups=groups, measures=measures, skipped_filters=skipped)


@dataclass
class Source:
    """FROM and WHERE of a filtered row set of `base` (alias t0), for SQL compile_query can't express."""

    from_sql: str
    where: list[str]
    params: list[Any]
    skipped_filters: list[Filter]

    def where_sql(self, *extra: str) -> str:
        parts = self.where + list(extra)
        return " WHERE " + " AND ".join(f"({w})" for w in parts) if parts else ""


def compile_source(base: str, profile: DatasetProfile, filters: list[Filter] | tuple = (), columns: list[str] | tuple = ()) -> tuple[Source, list[str]]:
    """(source, column expressions): `columns` (refs) as t0/t1... expressions, with the same
    automatic joins and filter handling as compile_query (unreachable filters are skipped)."""
    if profile.table(base) is None:
        raise QueryError(f"Unknown table '{base}'.")
    joins = _Joins(profile, base)
    exprs = []
    for ref in columns:
        alias, col = joins.resolve(ref)
        exprs.append(f"{alias}.{quote(col.name)}")
    params: list[Any] = []
    where: list[str] = []
    skipped: list[Filter] = []
    for f in filters:
        try:
            where.append(_filter_sql(f, joins, params))
        except QueryError:
            skipped.append(f)
    return Source(from_sql=joins.from_sql(), where=where, params=params, skipped_filters=skipped), exprs


_AGG_WORDS = {
    "sum": "Total",
    "avg": "Average",
    "min": "Minimum",
    "max": "Maximum",
    "count": "Number of",
    "count_distinct": "Number of distinct",
}


_CAMEL = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")


def label_words(label: str) -> list[str]:
    """Words of a header: 'totalAmount' -> ['total', 'amount'], 'avg_CTR_pct' -> ['avg', 'CTR', 'pct'].
    Acronyms keep their capitals ('ID' too); other words are lower case."""
    words = [w for w in re.split(r"[\s_]+", _CAMEL.sub(" ", str(label))) if w]
    return ["ID" if w.lower() == "id" else w if len(w) > 1 and w.isupper() else w.lower() for w in words]


def human_label(label: str) -> str:
    """A header as words for a sentence: 'totalAmount' -> 'total amount', 'Order Date' -> 'order date'."""
    return " ".join(label_words(label)) or str(label)


def _sentence_start(text: str) -> str:
    return text[:1].upper() + text[1:]


def _mid_sentence(text: str) -> str:
    """'Total amount' -> 'total amount'; an acronym ('GPA ...') stays as it is."""
    first = text.split(" ", 1)[0]
    return text if len(first) > 1 and first.isupper() else text[:1].lower() + text[1:]


def _label(ref: str, profile: DatasetProfile, base: str) -> str:
    """A column's human label; a linked table's column whose label another table also has says which table."""
    try:
        table, col = resolve_column(ref, profile, base)
    except QueryError:
        return ref
    text = human_label(col.label)
    if table != base and any(
        t.name != table and any(human_label(c.label) == text for c in t.columns) for t in profile.tables
    ):
        t = profile.table(table)
        text += f" ({human_label(t.label if t else table)})"
    return text


_SAME_AS_AGG = {"sum": {"total", "sum"}, "avg": {"average", "avg", "mean"}, "min": {"minimum", "min"}, "max": {"maximum", "max"}}


def _describe_simple(m: SimpleMeasure | Measure, profile: DatasetProfile, base: str) -> str:
    if m.agg == "count" and not m.column:
        if len(profile.tables) == 1:
            return "Number of rows"
        table = profile.table(base)
        return f"Number of rows in {human_label(table.label) if table else base}"
    label = _label(m.column or "", profile, base)
    first, _, rest = label.partition(" ")
    if rest and first.lower() in _SAME_AS_AGG.get(m.agg, ()):  # 'totalAmount' -> 'Total amount', not 'Total total amount'
        label = rest
    return f"{_AGG_WORDS[m.agg]} {label}"


def describe_query(q: Query, profile: DatasetProfile) -> str:
    """Plain-English description, e.g. 'Total amount, by region and month of order date'."""
    parts = []
    for m in q.measures:
        if m.agg == "ratio" and m.numerator and m.denominator:
            parts.append(f"{_describe_simple(m.numerator, profile, q.base)} ÷ {_mid_sentence(_describe_simple(m.denominator, profile, q.base))}")
        elif m.agg == "ratio":
            parts.append(human_label(m.as_) if m.as_ else "Ratio")
        else:
            parts.append(_describe_simple(m, profile, q.base))
    parts = [_sentence_start(parts[0])] + [_mid_sentence(p) for p in parts[1:]] if parts else parts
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
