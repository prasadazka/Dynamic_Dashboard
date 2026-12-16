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
    assert describe_query(query, retail.profile) == "Total totalAmount, by region and month of orderDate, where status = paid"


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
