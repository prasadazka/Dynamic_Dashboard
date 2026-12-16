"""Check chatbot SQL before running it: one read-only SELECT over the dataset's own tables.

This is a second line of defence. The DuckDB connection is also read-only with
external access disabled (see db.open_readonly).
"""
from __future__ import annotations

import sqlglot
from sqlglot import exp

_FORBIDDEN_FUNCTIONS = {
    "read_csv", "read_csv_auto", "read_parquet", "parquet_scan", "read_json", "read_json_auto",
    "read_json_objects", "read_ndjson", "read_text", "read_blob", "read_xlsx", "glob", "sniff_csv",
    "query", "query_table", "getenv", "current_setting",
}
_ALLOWED_ROOTS = tuple(t for t in (exp.Select, getattr(exp, "SetOperation", None), exp.Union, exp.Intersect, exp.Except) if t)


class UnsafeSQL(Exception):
    pass


def check_sql(sql: str, allowed_tables: set[str]) -> str:
    """Return the cleaned SQL, or raise UnsafeSQL with a message the model can act on."""
    sql = (sql or "").strip().rstrip(";").strip()
    if not sql:
        raise UnsafeSQL("The query is empty.")
    try:
        statements = [s for s in sqlglot.parse(sql, dialect="duckdb") if s is not None]
    except sqlglot.errors.ParseError as e:
        raise UnsafeSQL(f"Could not parse the SQL: {str(e).splitlines()[0][:200]}") from e
    if len(statements) != 1:
        raise UnsafeSQL("Only one statement is allowed.")
    root = statements[0]
    if not isinstance(root, _ALLOWED_ROOTS):
        raise UnsafeSQL("Only SELECT queries are allowed.")

    ctes = {cte.alias_or_name.lower() for cte in root.find_all(exp.CTE)}
    allowed = {t.lower() for t in allowed_tables} | ctes
    for node in root.walk():
        if isinstance(node, exp.Func):
            name = (node.name if isinstance(node, exp.Anonymous) else node.sql_name()).lower()
            if name in _FORBIDDEN_FUNCTIONS or type(node).__name__.lower().startswith("read"):
                raise UnsafeSQL(f"Function '{name}' is not allowed.")
        if isinstance(node, exp.Table):
            if not isinstance(node.this, exp.Identifier):
                raise UnsafeSQL("Only the dataset's tables can be queried.")
            if node.name.lower() not in allowed:
                raise UnsafeSQL(f"Unknown table '{node.name}'. Available tables: {', '.join(sorted(allowed_tables))}.")
    return sql
