"""Check chatbot SQL before running it: one read-only SELECT over the dataset's own tables.

This is a second line of defence. The DuckDB connection is also read-only, with
external access disabled and capped memory (see db.open_readonly).
"""
from __future__ import annotations

from typing import Optional

import sqlglot
from sqlglot import exp

MAX_SQL_CHARS = 20_000

_FORBIDDEN_FUNCTIONS = {
    "read_csv", "read_csv_auto", "read_parquet", "parquet_scan", "read_json", "read_json_auto",
    "read_json_objects", "read_ndjson", "read_text", "read_blob", "read_xlsx", "glob", "sniff_csv",
    "query", "query_table", "getenv", "current_setting",
    # Generators: one call can build a huge list or string without checking for
    # interrupts, so the query timeout doesn't stop it (list_sum(range(5e7)) ran 30s+).
    "range", "generate_series", "repeat", "repeat_row", "lpad", "rpad", "list_resize", "array_resize",
    # printf('%400000000s', x) and format('{:>400000000}', x) pad to any width the same way.
    "printf", "format",
}
# sqlglot normalises some of those names (range -> GenerateSeries, lpad -> Pad, printf -> Format),
# so match the node types too.
_FORBIDDEN_NODES = {exp.GenerateSeries: "range", exp.Repeat: "repeat", exp.Pad: "lpad/rpad"}
if hasattr(exp, "Format"):  # older sqlglot parses printf/format as Anonymous, caught by name
    _FORBIDDEN_NODES[exp.Format] = "printf/format"
# DuckDB's catalog views and table functions: never a dataset table.
_SYSTEM_PREFIXES = ("duckdb_", "sqlite_", "pragma_", "pg_")
_SYSTEM_NAMES = {"information_schema"}
_ALLOWED_ROOTS = tuple(t for t in (exp.Select, getattr(exp, "SetOperation", None), exp.Union, exp.Intersect, exp.Except) if t)


class UnsafeSQL(Exception):
    pass


def _is_system(name: str) -> bool:
    return name in _SYSTEM_NAMES or name.startswith(_SYSTEM_PREFIXES)


def check_sql(sql: str, allowed_tables: set[str]) -> str:
    """Return the cleaned SQL, or raise UnsafeSQL with a message the model can act on."""
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise UnsafeSQL("The query is empty.")
    if len(sql) > MAX_SQL_CHARS:
        raise UnsafeSQL(f"The query is too long (over {MAX_SQL_CHARS} characters). Write a shorter query.")
    try:
        statements = [s for s in sqlglot.parse(sql, dialect="duckdb") if s is not None]
    except sqlglot.errors.SqlglotError as e:  # ParseError, and TokenError for unterminated quotes
        raise UnsafeSQL(f"Could not parse the SQL: {str(e).splitlines()[0][:200]}. Check quoting: escape ' inside strings as ''.") from e
    except RecursionError as e:
        raise UnsafeSQL("The query is nested too deeply. Write a simpler query.") from e
    if len(statements) != 1:
        raise UnsafeSQL("Only one statement is allowed.")
    root = statements[0]
    if not isinstance(root, _ALLOWED_ROOTS):
        raise UnsafeSQL("Only SELECT queries are allowed.")
    tables = {t.lower() for t in allowed_tables}
    try:
        _check(root, frozenset(), tables, allowed_tables)
    except RecursionError as e:
        raise UnsafeSQL("The query is nested too deeply. Write a simpler query.") from e
    return sql


def _with_of(node: exp.Expression) -> Optional[exp.With]:
    for value in node.args.values():
        if isinstance(value, exp.With):
            return value
    return None


def _check(node: exp.Expression, ctes: frozenset[str], tables: set[str], allowed_tables: set[str]) -> None:
    """Walk the tree; ctes holds the CTE names visible at this point (scoped, not global)."""
    _check_node(node, ctes, tables, allowed_tables)
    with_ = _with_of(node)
    if with_ is not None:
        if with_.args.get("recursive"):
            raise UnsafeSQL("WITH RECURSIVE is not allowed.")
        scope = set(ctes)
        for cte in with_.expressions:
            _check(cte.this, frozenset(scope), tables, allowed_tables)  # sees only earlier CTEs
            scope.add(cte.alias_or_name.lower())
        ctes = frozenset(scope)
    for child in node.iter_expressions():
        if child is not with_:
            _check(child, ctes, tables, allowed_tables)


def _check_node(node: exp.Expression, ctes: frozenset[str], tables: set[str], allowed_tables: set[str]) -> None:
    if isinstance(node, exp.Func):
        name = (node.name if isinstance(node, exp.Anonymous) else node.sql_name()).lower()
        for kind, label in _FORBIDDEN_NODES.items():
            if isinstance(node, kind):
                raise UnsafeSQL(f"Function '{label}' is not allowed.")
        if name in _FORBIDDEN_FUNCTIONS or _is_system(name) or type(node).__name__.lower().startswith("read"):
            raise UnsafeSQL(f"Function '{name}' is not allowed.")
    if isinstance(node, exp.Table):
        if not isinstance(node.this, exp.Identifier):
            raise UnsafeSQL("Only the dataset's tables can be queried.")
        if node.args.get("db") or node.args.get("catalog"):
            qualified = ".".join(p for p in (node.catalog, node.db, node.name) if p)
            raise UnsafeSQL(
                f"Unknown table '{qualified}': don't use a schema or database prefix, write just the table name. "
                f"Available tables: {', '.join(sorted(allowed_tables))}."
            )
        name = node.name.lower()
        if name in tables:
            return
        if _is_system(name):
            raise UnsafeSQL(f"Table '{node.name}' is not allowed. Available tables: {', '.join(sorted(allowed_tables))}.")
        if name not in ctes:
            raise UnsafeSQL(f"Unknown table '{node.name}'. Available tables: {', '.join(sorted(allowed_tables))}.")
