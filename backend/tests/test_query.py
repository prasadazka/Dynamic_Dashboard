import duckdb
import pytest

from backend.datasets.db import QueryTimeout, json_safe, run_query
from backend.datasets.query import Filter, Query, QueryError, compile_query, describe_query


def q(**kw) -> Query:
    return Query.model_validate(kw)


def run(loaded, query, extra=()):
    compiled = compile_query(query, loaded.profile, extra)
    with loaded.connect() as con:
        cols, rows, _ = run_query(con, compiled.sql, compiled.params)
    return compiled, [dict(zip(cols, r)) for r in rows]


def test_sum_matches_pandas(retail):
    _, rows = run(retail, q(base="orders", measures=[{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}]))
    assert rows[0]["revenue"] == pytest.approx(retail.frames["orders"]["total_amount"].sum())


def test_join_does_not_inflate_totals(retail):
    query = q(
        base="orders",
        measures=[{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}],
        group_by=[{"column": "customers.region"}],
    )
    compiled, rows = run(retail, query)
    assert "LEFT JOIN" in compiled.sql
    assert sum(r["revenue"] for r in rows) == pytest.approx(retail.frames["orders"]["total_amount"].sum())
    orders, customers = retail.frames["orders"], retail.frames["customers"]
    expected = orders.merge(customers, on="customer_id").groupby("region")["total_amount"].sum()
    assert {r["region"]: r["revenue"] for r in rows} == pytest.approx(expected.to_dict())


def test_two_joins_and_month_grain(retail):
    query = q(
        base="orders",
        measures=[{"agg": "count", "as": "orders"}],
        group_by=[{"column": "orders.order_date", "grain": "month"}, {"column": "products.category"}],
    )
    compiled, rows = run(retail, query)
    assert compiled.groups == ["order_date_month", "category"]
    assert sum(r["orders"] for r in rows) == 300
    assert rows[0]["order_date_month"] <= rows[-1]["order_date_month"]


def test_ratio_and_filter(retail):
    query = q(
        base="orders",
        measures=[{"agg": "ratio", "numerator": {"agg": "sum", "column": "orders.total_amount"}, "denominator": {"agg": "count"}, "as": "avg_order"}],
        filters=[{"column": "orders.status", "op": "=", "value": ["paid"]}],
    )
    _, rows = run(retail, query)
    paid = retail.frames["orders"].query("status == 'paid'")
    assert rows[0]["avg_order"] == pytest.approx(paid["total_amount"].mean())


def test_date_between_filter(retail):
    query = q(
        base="orders",
        measures=[{"agg": "count", "as": "n"}],
        filters=[{"column": "orders.order_date", "op": "between", "value": ["2024-03-01", "2024-03-31"]}],
    )
    _, rows = run(retail, query)
    d = retail.frames["orders"]["order_date"]
    assert rows[0]["n"] == int(((d >= "2024-03-01") & (d <= "2024-03-31")).sum())


def test_sort_and_limit(retail):
    query = q(
        base="orders",
        measures=[{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}],
        group_by=[{"column": "products.product_name"}],
        sort={"by": "revenue", "dir": "desc"},
        limit=3,
    )
    _, rows = run(retail, query)
    assert len(rows) == 3
    assert rows[0]["revenue"] >= rows[1]["revenue"] >= rows[2]["revenue"]


def test_sort_by_group_column_reference(retail):
    # Gemini often sorts a time series by the source column rather than the output name.
    for by in ("orders.order_date", "order_date"):
        query = q(
            base="orders",
            measures=[{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}],
            group_by=[{"column": "orders.order_date", "grain": "month"}],
            sort={"by": by, "dir": "asc"},
        )
        compiled = compile_query(query, retail.profile)
        assert compiled.sql.endswith('ORDER BY "order_date_month" ASC NULLS LAST LIMIT 1000')


def test_unreachable_extra_filter_is_skipped(retail):
    # customers can't reach orders (links only go orders -> customers)
    query = q(base="customers", measures=[{"agg": "count", "as": "n"}])
    flt = Filter(column="orders.status", op="=", value=["paid"])
    compiled, rows = run(retail, query, [flt])
    assert compiled.skipped_filters == [flt]
    assert rows[0]["n"] == 40


@pytest.mark.parametrize(
    "query, message",
    [
        ({"base": "nope", "measures": [{"agg": "count"}]}, "Unknown table"),
        ({"base": "orders", "measures": [{"agg": "sum", "column": "orders.nope"}]}, "Unknown column"),
        ({"base": "orders", "measures": [{"agg": "sum", "column": "orders.status"}]}, "isn't numeric"),
        ({"base": "customers", "measures": [{"agg": "count"}], "group_by": [{"column": "orders.status"}]}, "not linked"),
        ({"base": "orders", "measures": [{"agg": "count"}], "group_by": [{"column": "orders.status", "grain": "month"}]}, "not a date"),
        ({"base": "orders", "measures": [{"agg": "ratio", "as": "r"}]}, "numerator"),
        ({"base": "orders", "measures": [{"agg": "count", "as": "n"}], "sort": {"by": "missing"}}, "Can't sort"),
        ({"base": "orders", "measures": [{"agg": "count"}], "filters": [{"column": "orders.quantity", "op": ">", "value": ["many"]}]}, "not a number"),
    ],
)
def test_invalid_queries(retail, query, message):
    with pytest.raises(QueryError, match=message):
        compile_query(Query.model_validate(query), retail.profile)


def test_describe(retail):
    query = q(
        base="orders",
        measures=[{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}],
        group_by=[{"column": "customers.region"}, {"column": "orders.order_date", "grain": "month"}],
        filters=[{"column": "orders.status", "op": "=", "value": ["paid"]}],
    )
    assert describe_query(query, retail.profile) == "Total amount, by region and month of order date, where status = paid"


def test_timeout(retail):
    with retail.connect() as con:
        with pytest.raises(QueryTimeout):
            run_query(con, "SELECT count(*) FROM range(10000000000) a", timeout_s=0.3)


def test_readonly_connection_blocks_files_and_writes(retail):
    with retail.connect() as con:
        with pytest.raises(duckdb.Error):
            con.execute("SELECT * FROM read_csv('sample_data/hr_employee_data.csv')").fetchall()
        with pytest.raises(duckdb.Error):
            con.execute("DROP TABLE orders")


def test_json_safe():
    import datetime as dt
    import decimal

    assert json_safe(float("nan")) is None
    assert json_safe(decimal.Decimal("1.5")) == 1.5
    assert json_safe(dt.datetime(2024, 1, 1)) == "2024-01-01"
    assert json_safe(dt.datetime(2024, 1, 1, 9, 30)) == "2024-01-01T09:30:00"


# --- review fixes: filter values, sorting, limits, describe, read-only settings ---

EVENTS_CSV = (
    b"event_id,happened_at,active,qty\n"
    b"E1,2024-03-01 09:00:00,true,1\n"
    b"E2,2024-03-15 12:00:00,false,2\n"
    b"E3,2024-03-31 10:00:00,true,3\n"
    b"E4,2024-04-01 00:00:00,false,4\n"
)


@pytest.fixture
def events(tmp_path):
    from backend.tests.conftest import Loaded

    return Loaded([("events.csv", EVENTS_CSV)], tmp_path)


def _count(loaded, base, *filters):
    _, rows = run(loaded, q(base=base, measures=[{"agg": "count", "as": "n"}], filters=list(filters)))
    return rows[0]["n"]


@pytest.mark.parametrize("op, value", [("<", "1.5"), ("=", "1.5"), (">=", "2.5"), ("!=", "3.0"), ("<=", 2)])
def test_integer_filter_keeps_fractional_values(retail, op, value):
    qty = retail.frames["orders"]["quantity"]
    expected = int({"<": qty < 1.5, "=": qty == 1.5, ">=": qty >= 2.5, "!=": qty != 3, "<=": qty <= 2}[op].sum())
    assert _count(retail, "orders", {"column": "orders.quantity", "op": op, "value": [value]}) == expected


@pytest.mark.parametrize(
    "column, value, message",
    [
        ("orders.quantity", "inf", "not a finite number"),
        ("orders.quantity", "1e400", "not a finite number"),
        ("orders.total_amount", "nan", "not a finite number"),
        ("orders.order_date", "last month", "not a date"),
        ("orders.order_date", "now", "not a date"),
        ("orders.order_date", "", "not a date"),
        ("events.active", "maybe", "true or false"),
    ],
)
def test_bad_filter_values_rejected_at_compile_time(retail, events, column, value, message):
    loaded = events if column.startswith("events.") else retail
    flt = {"column": column, "op": "=", "value": [value]}
    base = column.split(".")[0]
    with pytest.raises(QueryError, match=message):
        compile_query(q(base=base, measures=[{"agg": "count"}], filters=[flt]), loaded.profile)
    # as a dashboard filter it is skipped, not fatal
    extra = Filter.model_validate(flt)
    compiled, rows = run(loaded, q(base=base, measures=[{"agg": "count", "as": "n"}]), [extra])
    assert compiled.skipped_filters == [extra]
    assert rows[0]["n"] == len(loaded.frames[base])


@pytest.mark.parametrize("value, expected", [("true", 2), ("No", 2), ("1", 2), ("f", 2)])
def test_boolean_filter_values(events, value, expected):
    assert _count(events, "events", {"column": "events.active", "op": "=", "value": [value]}) == expected


@pytest.mark.parametrize(
    "values, expected",
    [
        (["2024-03-01", "2024-03-31"], 3),  # whole last day, including 10:00
        (["2024-03-01", "2024-03-31 09:00"], 2),  # an explicit time is exact
        (["2024-03-15T12:00:00", "2024-04-01"], 3),
    ],
)
def test_date_between_includes_whole_last_day(events, values, expected):
    assert _count(events, "events", {"column": "events.happened_at", "op": "between", "value": values}) == expected


def test_sort_by_measure_original_name(retail):
    query = q(
        base="orders",
        measures=[{"agg": "sum", "column": "orders.total_amount", "as": "Total Revenue"}],
        group_by=[{"column": "customers.region"}],
        sort={"by": "Total Revenue", "dir": "asc"},
    )
    compiled, rows = run(retail, query)
    assert 'ORDER BY "Total_Revenue" ASC' in compiled.sql
    assert rows[0]["Total_Revenue"] <= rows[-1]["Total_Revenue"]


@pytest.mark.parametrize("limit", [0, -1])
def test_limit_must_be_positive(limit):
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        q(base="orders", measures=[{"agg": "count"}], limit=limit)


def test_describe_ratio_without_parts(retail):
    assert describe_query(q(base="orders", measures=[{"agg": "ratio", "as": "Margin"}]), retail.profile) == "Margin"
    assert describe_query(q(base="orders", measures=[{"agg": "ratio"}]), retail.profile) == "Ratio"


def test_readonly_connection_settings_are_capped_and_locked(retail):
    with retail.connect() as con, retail.connect() as other:
        for sql in ("SET threads=64", "SET memory_limit='50GB'", "SET lock_configuration=false", "SELECT 1; SET threads=8"):
            with pytest.raises(duckdb.Error, match="locked"):
                con.execute(sql)
        settings = dict(other.execute(
            "SELECT name, value FROM duckdb_settings() WHERE name IN "
            "('threads', 'enable_external_access', 'autoload_known_extensions', 'autoinstall_known_extensions', "
            "'max_temp_directory_size', 'lock_configuration')"
        ).fetchall())
        assert settings == {
            "threads": "2",
            "enable_external_access": "false",
            "autoload_known_extensions": "false",
            "autoinstall_known_extensions": "false",
            "max_temp_directory_size": "0 bytes",
            "lock_configuration": "true",
        }
        assert other.execute("SELECT current_setting('memory_limit')").fetchone()[0] == "244.1 MiB"


def test_unlimited_compiles_without_a_row_limit(retail):
    q = Query(base="orders", measures=[{"agg": "count", "as": "n"}], group_by=[{"column": "orders.order_id"}], limit=5)
    assert " LIMIT 5" in compile_query(q, retail.profile).sql
    compiled = compile_query(q, retail.profile, unlimited=True)
    assert "LIMIT" not in compiled.sql
    with retail.connect() as con:
        _, rows, _ = run_query(con, compiled.sql, compiled.params, max_rows=5000)
    assert len(rows) == 300


# ---------- final review: memory budget ----------
def test_readonly_memory_limit_and_build_settings(retail, tmp_path, monkeypatch):
    from backend.datasets import db

    assert db.READONLY_MEMORY_LIMIT == "256MB"
    with retail.connect() as con:
        assert con.execute("SELECT current_setting('memory_limit')").fetchone()[0] == "244.1 MiB"
    seen = []
    real = duckdb.connect

    def spy(*args, **kwargs):
        seen.append(kwargs.get("config"))
        return real(*args, **kwargs)

    monkeypatch.setattr(db.duckdb, "connect", spy)
    db.build_database(tmp_path / "b.duckdb", retail.ingest.tables)
    assert seen and seen[0]["memory_limit"] == db.BUILD_MEMORY_LIMIT and seen[0]["threads"] == 2


def test_queries_wait_for_a_slot_and_give_up_as_busy(retail, monkeypatch):
    import threading
    import time

    from backend.datasets import db

    db.configure_query_slots(1)
    monkeypatch.setattr(db, "QUERY_SLOT_WAIT_S", 0.2)
    try:
        with retail.connect() as con:
            assert run_query(con, "SELECT 1")[1] == [[1]]  # takes and gives back the slot
            assert db._query_slots.acquire(timeout=1)  # someone else is running a query
            t0 = time.monotonic()
            with pytest.raises(db.QueryBusy):
                run_query(con, "SELECT 1")
            assert time.monotonic() - t0 < 2
            threading.Timer(0.05, db._query_slots.release).start()
            assert run_query(con, "SELECT 2")[1] == [[2]]  # the slot came back in time
            with pytest.raises(duckdb.Error):
                run_query(con, "SELECT nope")
            assert run_query(con, "SELECT 3")[1] == [[3]]  # a failing query gave its slot back
    finally:
        db.configure_query_slots(db.DEFAULT_QUERY_SLOTS)


def test_describe_uses_human_labels(retail, load):
    from backend.datasets.query import human_label

    assert [human_label(x) for x in ("totalAmount", "Order Date", "unit_price", "GPA", "customerId", "avg_CTR_pct")] == [
        "total amount", "order date", "unit price", "GPA", "customer ID", "avg CTR pct"]
    describe = lambda **kw: describe_query(q(base="orders", **kw), retail.profile)  # noqa: E731
    ratio = {"agg": "ratio", "numerator": {"agg": "sum", "column": "orders.total_amount"}, "denominator": {"agg": "sum", "column": "orders.quantity"}, "as": "r"}
    assert describe(measures=[ratio]) == "Total amount ÷ total quantity"
    assert describe(measures=[{"agg": "avg", "column": "orders.unit_price", "as": "p"}, {"agg": "count_distinct", "column": "orders.customer_id", "as": "c"}]) == (
        "Average unit price and number of distinct customer ID")
    # Several tables: a row count says which table; a linked column is qualified only when its label is ambiguous.
    assert describe(measures=[{"agg": "count", "as": "n"}], group_by=[{"column": "customers.segment"}]) == "Number of rows in orders, by segment"
    assert describe(measures=[{"agg": "count", "as": "n"}], group_by=[{"column": "customers.customer_id"}]) == "Number of rows in orders, by customer ID (customers)"
    # One table: no table names at all.
    sales = load("retail_sales_data.csv").profile
    t = sales.tables[0].name
    text = describe_query(q(base=t, measures=[{"agg": "count", "as": "n"}], group_by=[{"column": f"{t}.date", "grain": "month"}]), sales)
    assert text == "Number of rows, by month of date"
    assert t not in describe_query(q(base=t, measures=[{"agg": "sum", "column": f"{t}.total_amount", "as": "x"}]), sales)
