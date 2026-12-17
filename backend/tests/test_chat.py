import pytest

from backend.datasets.chat import answer_question, build_system
from backend.datasets.llm import LLMBusy, LLMError
from backend.datasets.query import Filter
from backend.datasets.sql_guard import UnsafeSQL, check_sql
from backend.tests.fakes import FakeLLM, turn

TABLES = {"orders", "customers", "products"}


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1",
        'SELECT "region", sum("total_amount") FROM orders JOIN customers USING (customer_id) GROUP BY 1',
        "WITH x AS (SELECT * FROM orders) SELECT count(*) FROM x",
        "SELECT status FROM orders UNION SELECT region FROM customers;",
    ],
)
def test_guard_allows_selects(sql):
    assert check_sql(sql, TABLES)


@pytest.mark.parametrize(
    "sql, message",
    [
        ("", "empty"),
        ("DROP TABLE orders", "Only SELECT"),
        ("SELECT 1; DROP TABLE orders", "one statement"),
        ("ATTACH 'x.db'", "Only SELECT"),
        ("COPY orders TO 'x.csv'", "Only SELECT"),
        ("PRAGMA version", "Only SELECT"),
        ("INSTALL httpfs", "Only SELECT"),
        ("SELECT * FROM read_csv('/etc/passwd')", "not allowed|dataset's tables"),
        ("SELECT * FROM 'secrets.csv'", "Unknown table"),
        ("SELECT * FROM information_schema.tables", "Unknown table"),
        ("SELECT * FROM pg_catalog.pg_tables", "Unknown table"),
        ("SELECT getenv('HOME')", "not allowed"),
    ],
)
def test_guard_rejects(sql, message):
    with pytest.raises(UnsafeSQL, match=message):
        check_sql(sql, TABLES)


def test_answer_with_chart_from_real_results(retail):
    sql = 'SELECT c."region", round(sum(o."total_amount"), 2) AS revenue FROM orders o JOIN customers c ON o."customer_id" = c."customer_id" GROUP BY 1 ORDER BY 2 DESC'
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": sql})),
        turn(("final_answer", {
            "answer": "**North** leads.",
            "chart": {"result_index": 0, "type": "bar", "title": "Revenue by region", "x": "region", "y": ["revenue"]},
            "followups": ["a", "b", "c", "d"],
        })),
    ])
    result = answer_question("Revenue by region?", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.answer == "**North** leads."
    assert result.sql == [sql]
    assert result.followups == ["a", "b", "c"]
    orders, customers = retail.frames["orders"], retail.frames["customers"]
    expected = orders.merge(customers, on="customer_id").groupby("region")["total_amount"].sum().round(2)
    assert {r["region"]: r["revenue"] for r in result.chart["rows"]} == pytest.approx(expected.to_dict())
    tool_message = llm.chat_calls[1]["messages"][-1]
    assert tool_message["role"] == "tool" and tool_message["responses"][0][1]["columns"] == ["region", "revenue"]


def test_sql_error_goes_back_to_model(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT nope FROM orders"})),
        turn(("run_sql", {"sql": "DROP TABLE orders"})),
        turn(("final_answer", {"answer": "Done.", "followups": []})),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    errors = [m["responses"][0][1]["error"] for m in llm.chat_calls[2]["messages"] if m["role"] == "tool"]
    assert "nope" in errors[0]
    assert "Only SELECT" in errors[1]
    assert result.sql == []


def test_bad_chart_reference_is_dropped(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, count(*) AS n FROM orders GROUP BY 1"})),
        turn(("final_answer", {"answer": "x", "chart": {"result_index": 5, "type": "bar", "title": "t", "x": "status", "y": ["n"]}, "followups": []})),
    ])
    assert answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm).chart is None


def test_text_values_cannot_be_plotted(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, max(order_id) AS m FROM orders GROUP BY 1"})),
        turn(("final_answer", {"answer": "x", "chart": {"result_index": 0, "type": "bar", "title": "t", "x": "status", "y": ["m"]}, "table": {"result_index": 0}, "followups": []})),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.chart is None
    assert result.table["columns"] == ["status", "m"]


def test_step_limit_forces_final_answer(retail):
    loops = [turn(("run_sql", {"sql": "SELECT 1"})) for _ in range(2)]
    llm = FakeLLM(turns=loops + [turn(("final_answer", {"answer": "Best effort.", "followups": []}))])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm, max_steps=2)
    assert result.answer == "Best effort."
    assert llm.chat_calls[-1]["tools"] == ["final_answer"]


def test_history_and_filters_reach_the_model(retail):
    llm = FakeLLM(turns=[turn(("final_answer", {"answer": "ok", "followups": []}))])
    answer_question(
        "and by segment?",
        profile=retail.profile,
        db_path=retail.db_path,
        llm=llm,
        history=[{"question": "Revenue by region?", "answer": "North leads.", "sql": ["SELECT 1"]}],
        filters=[Filter(column="customers.region", op="in", value=["North"])],
    )
    call = llm.chat_calls[0]
    assert [m["role"] for m in call["messages"]] == ["user", "model", "user"]
    assert "SQL used" in call["messages"][1]["text"]
    assert "customers.region in ['North']" in call["system"]
    assert '"orders"."customer_id" = "customers"."customer_id"' in call["system"]


def test_build_system_without_links(load):
    data = load("hr_employee_data.csv")
    assert "(none: tables are not linked)" in build_system(data.profile, [])


# --- guard: ordinary analytical SQL must keep passing -------------------------------------

ANALYTICAL_SQL = [
    'SELECT p."category", sum(o."total_amount") AS revenue FROM orders o JOIN products p ON o."product_id" = p."product_id" GROUP BY 1 ORDER BY 2 DESC LIMIT 5',
    'SELECT c."region", count(*) FROM orders o LEFT JOIN customers c ON o."customer_id" = c."customer_id" GROUP BY ALL HAVING count(*) > 2',
    "WITH a AS (SELECT * FROM orders), b AS (SELECT customer_id, sum(total_amount) AS t FROM a GROUP BY 1) SELECT * FROM b ORDER BY t DESC",
    "WITH a AS (SELECT * FROM orders) SELECT * FROM (SELECT customer_id FROM a) s WHERE customer_id IN (SELECT customer_id FROM a)",
    "WITH orders AS (SELECT * FROM orders WHERE status = 'Shipped') SELECT count(*) FROM orders",
    'SELECT "order_id", sum("total_amount") OVER (PARTITION BY "customer_id" ORDER BY "order_date" ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running FROM orders',
    "SELECT customer_id, rank() OVER (ORDER BY sum(total_amount) DESC) AS r, lag(sum(total_amount)) OVER (ORDER BY customer_id) FROM orders GROUP BY 1",
    "SELECT * FROM orders QUALIFY row_number() OVER (PARTITION BY customer_id ORDER BY order_date DESC) = 1",
    "SELECT date_trunc('month', \"order_date\") AS m, sum(total_amount) FROM orders WHERE \"order_date\" >= DATE '2024-01-01' GROUP BY 1 ORDER BY 1",
    "SELECT extract(year FROM order_date) AS y, strftime(order_date, '%Y-%m') AS ym, count(*) FROM orders GROUP BY 1, 2",
    "SELECT order_date + INTERVAL 7 DAY, CAST(order_date AS DATE), order_date::DATE, strptime('2024-01-01', '%Y-%m-%d') FROM orders",
    "SELECT CASE WHEN total_amount > 100 THEN 'big' ELSE 'small' END AS size, coalesce(status, 'n/a'), NULLIF(quantity, 0) FROM orders",
    "SELECT region, string_agg(customer_name, ', ' ORDER BY customer_name) FROM customers GROUP BY 1",
    "SELECT quantile_cont(total_amount, 0.9), median(total_amount), round(avg(total_amount), 2), percentile_cont(0.5) WITHIN GROUP (ORDER BY total_amount) FROM orders",
    "SELECT count(DISTINCT customer_id), count(*) FILTER (WHERE status ILIKE 'ship%') FROM orders",
    "SELECT status FROM orders UNION ALL SELECT region FROM customers",
    "SELECT * FROM orders o WHERE EXISTS (SELECT 1 FROM customers c WHERE c.customer_id = o.customer_id AND c.segment = 'Business')",
    "SELECT round(100.0 * sum(total_amount) / (SELECT sum(total_amount) FROM orders), 1) AS pct FROM orders WHERE status = 'Women''s'",
    'SELECT * FROM "ORDERS" LIMIT 5',
    "SELECT x FROM unnest([1, 2, 3]) AS u(x)",
]


@pytest.mark.parametrize("sql", ANALYTICAL_SQL)
def test_guard_allows_analytical_sql(sql):
    assert check_sql(sql, TABLES)


def test_analytical_sql_actually_runs(retail):
    from backend.datasets.db import run_query

    with retail.connect() as con:
        for sql in ANALYTICAL_SQL:
            run_query(con, check_sql(sql, TABLES), max_rows=5)


# --- guard: probes from review -----------------------------------------------------------

@pytest.mark.parametrize(
    "sql, message",
    [
        # sqlglot TokenError, not ParseError
        ("SELECT * FROM orders WHERE status = 'Women's'", "parse"),
        ("SELECT 'unterminated", "parse"),
        # qualified names and system views, with and without a same-named CTE
        ("WITH tables AS (SELECT 1) SELECT * FROM information_schema.tables", "schema"),
        ("WITH pg_class AS (SELECT 1) SELECT * FROM pg_catalog.pg_class", "schema"),
        ("SELECT * FROM main.orders", "schema"),
        ("SELECT * FROM data.main.orders", "schema"),
        ("SELECT * FROM sqlite_master", "not allowed"),
        ("WITH sqlite_master AS (SELECT 1) SELECT * FROM sqlite_master", "not allowed"),
        ("SELECT * FROM duckdb_databases", "not allowed"),
        ("SELECT * FROM duckdb_databases()", "not allowed|dataset's tables"),
        ("SELECT * FROM pg_class", "not allowed"),
        ("SELECT * FROM information_schema", "not allowed"),
        ("SELECT * FROM pragma_table_info('orders')", "not allowed|dataset's tables"),
        ("SELECT duckdb_settings()", "not allowed"),
        # CTE names only count inside the WITH that defines them
        ("SELECT * FROM (WITH x AS (SELECT 1) SELECT * FROM x) t, x", "Unknown table 'x'"),
        ("WITH a AS (SELECT * FROM b), b AS (SELECT 1) SELECT * FROM a", "Unknown table 'b'"),
        ("SELECT * FROM orders WHERE customer_id IN (WITH x AS (SELECT 1) SELECT 1) UNION ALL SELECT * FROM x", "Unknown table 'x'"),
        # generators that ignore the timeout or blow up memory
        ("SELECT list_sum(range(50000000))", "range"),
        ("SELECT * FROM range(10)", "range|dataset's tables"),
        ("SELECT unnest(range(5))", "range"),
        ("SELECT generate_series(1, 5)", "range"),
        ("SELECT * FROM generate_series(1, 5)", "range|dataset's tables"),
        ("SELECT repeat('a', 1000000000)", "repeat"),
        ("SELECT lpad('a', 400000000, 'b')", "pad"),
        ("SELECT rpad(status, 400000000, 'b') FROM orders", "pad"),
        ("SELECT list_resize([1], 100000000)", "list_resize"),
        ("SELECT array_resize([1], 100000000)", "array_resize"),
        # printf/format pad to any width: one call builds a huge string
        ("SELECT printf('%0*d', 400000000, 1)", "printf|format"),
        ("SELECT printf('%400000000s', status) FROM orders", "printf|format"),
        ("SELECT format('{:>400000000}', 'a')", "printf|format"),
        ("SELECT length(FORMAT('{}', status)) FROM orders", "printf|format"),
        ("SELECT * FROM orders WHERE status = printf('%s', 'paid')", "printf|format"),
        ("WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM t) SELECT * FROM t", "RECURSIVE"),
        ("SELECT 1 FROM orders WHERE " + " OR ".join(["status = 'x'"] * 2000), "too long"),
    ],
)
def test_guard_rejects_review_probes(sql, message):
    with pytest.raises(UnsafeSQL, match=f"(?i){message}"):
        check_sql(sql, TABLES)


# --- chat loop ------------------------------------------------------------------------------

def _tool_results(llm, call_index=-1):
    return [r for m in llm.chat_calls[call_index]["messages"] if m["role"] == "tool" for _, r in m["responses"]]


def _final(**args):
    return turn(("final_answer", {"answer": "ok", "followups": [], **args}))


def test_token_error_sql_goes_back_to_model(retail):
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT count(*) FROM orders WHERE status = 'Women's'"})), _final()])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.answer == "ok"
    assert "parse" in _tool_results(llm)[0]["error"]


def test_unexpected_query_failure_goes_back_to_model(retail, monkeypatch, caplog):
    from backend.datasets import chat

    def boom(*a, **k):
        raise RuntimeError("driver exploded")

    monkeypatch.setattr(chat, "run_query", boom)
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT 1"})), _final()])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.answer == "ok" and result.sql == []
    assert "error" in _tool_results(llm)[0]
    assert "driver exploded" in caplog.text


def test_query_budget_per_question(retail):
    from backend.datasets.chat import MAX_QUERIES

    many = turn(*[("run_sql", {"sql": f"SELECT {i} AS n"}) for i in range(MAX_QUERIES + 3)])
    llm = FakeLLM(turns=[many, turn(("run_sql", {"sql": "SELECT 99"})), _final()])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    responses = _tool_results(llm)
    assert len(result.sql) == MAX_QUERIES
    assert all("rows" in r for r in responses[:MAX_QUERIES])
    assert all(r == {"error": "Query budget used up; answer with what you have."} for r in responses[MAX_QUERIES:])
    assert len(responses) == MAX_QUERIES + 4


def test_deadline_offers_only_final_answer(retail, monkeypatch):
    from backend.datasets import chat

    clock = iter([0.0, 1.0, chat.CHAT_DEADLINE_S + 1, chat.CHAT_DEADLINE_S + 2, chat.CHAT_DEADLINE_S + 3])
    monkeypatch.setattr(chat, "_now", lambda: next(clock))
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT 1"})), _final(answer="late")])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.answer == "late"
    assert llm.chat_calls[0]["tools"] == ["run_sql", "final_answer"]
    assert llm.chat_calls[1]["tools"] == ["final_answer"]


def test_deadline_stops_loop_when_model_ignores_it(retail, monkeypatch):
    from backend.datasets import chat

    monkeypatch.setattr(chat, "_now", iter([0.0] + [chat.CHAT_DEADLINE_S + 1] * 10).__next__)
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT 1"})) for _ in range(5)])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert "couldn't finish" in result.answer
    assert len(llm.chat_calls) == 1


@pytest.mark.parametrize("error", [LLMError("down"), LLMBusy("429")])
def test_llm_errors_propagate(retail, error):
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT 1"}))], fail_chat=error)
    with pytest.raises(type(error)):
        answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)


def test_empty_result_gives_no_chart(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, count(*) AS n FROM orders WHERE status = 'nope' GROUP BY 1"})),
        _final(chart={"result_index": 0, "type": "bar", "title": "t", "x": "status", "y": ["n"]}, table={"result_index": 0}),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.chart is None
    assert result.table == {"columns": ["status", "n"], "rows": []}


def test_duplicate_column_names_are_renamed(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status AS a, count(*) AS a, 1 AS a_2 FROM orders GROUP BY 1"})),
        _final(chart={"result_index": 0, "type": "bar", "title": "t", "x": "a", "y": ["a_3"]}),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    response = _tool_results(llm)[0]
    assert response["columns"] == ["a", "a_3", "a_2"]
    assert "a_3" in response["note"]
    expected = retail.frames["orders"].groupby("status").size().to_dict()
    assert {r["a"]: r["a_3"] for r in result.chart["rows"]} == expected


def test_pie_folds_extra_rows_into_other(retail):
    sql = "SELECT order_id, total_amount FROM orders ORDER BY order_id LIMIT 20"
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": sql})),
        _final(chart={"result_index": 0, "type": "pie", "title": "t", "x": "order_id", "y": ["total_amount"]}),
    ])
    chart = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm).chart
    top20 = retail.frames["orders"].sort_values("order_id").head(20)
    assert len(chart["rows"]) == 8
    assert chart["rows"][-1]["order_id"] == "Other"
    assert sum(r["total_amount"] for r in chart["rows"]) == pytest.approx(top20["total_amount"].sum())
    top7 = top20["total_amount"].nlargest(7).tolist()
    assert [r["total_amount"] for r in chart["rows"][:7]] == pytest.approx(top7)


def test_pie_of_partial_result_is_dropped(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT order_id, total_amount FROM orders"})),
        _final(chart={"result_index": 0, "type": "pie", "title": "t", "x": "order_id", "y": ["total_amount"]}),
    ])
    assert _tool_results_more(llm, retail) is None


def _tool_results_more(llm, retail):
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert _tool_results(llm)[0]["more_rows"] is True
    return result.chart


@pytest.mark.parametrize("kind, rows", [("bar", 20), ("line", 200)])
def test_bar_and_line_charts_flag_truncation(retail, kind, rows):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT order_id, total_amount FROM orders ORDER BY order_id"})),
        _final(chart={"result_index": 0, "type": kind, "title": "t", "x": "order_id", "y": ["total_amount"]}),
    ])
    chart = _tool_results_more(llm, retail)
    assert len(chart["rows"]) == rows and chart["truncated"] is True


def test_small_bar_chart_is_not_flagged(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, count(*) AS n FROM orders GROUP BY 1"})),
        _final(chart={"result_index": 0, "type": "bar", "title": "t", "x": "status", "y": ["n", "n"]}),
    ])
    chart = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm).chart
    assert chart["series"] == ["n"]
    assert "truncated" not in chart


def test_oversized_result_is_bounded_for_the_model_only(retail):
    import json

    from backend.datasets.chat import RESULT_ROWS

    sql = "SELECT order_id, total_amount, (SELECT string_agg(status || customer_id, ',') FROM orders) AS blob FROM orders ORDER BY order_id"
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": sql})),
        _final(chart={"result_index": 0, "type": "line", "title": "t", "x": "order_id", "y": ["total_amount"]}, table={"result_index": 0}),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    response = _tool_results(llm)[0]
    assert response["truncated"] is True
    assert len(json.dumps(response)) <= 30_000
    assert 0 < len(response["rows"]) < RESULT_ROWS
    assert all(len(r[2]) <= 301 for r in response["rows"])
    assert len(result.chart["rows"]) == RESULT_ROWS
    assert len(result.table["rows"][0][2]) > 1000
    assert result.table["truncated"] is True


def test_argument_coercion(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, count(*) AS n, status = 'Shipped' AS shipped FROM orders GROUP BY 1"})),
        turn(("final_answer", {
            "answer": "x" * 10_000,
            "chart": {"result_index": 0, "type": "bar", "title": "t", "x": "status", "y": ["shipped"]},
            "table": {"result_index": 0, "columns": "status"},
            "followups": "What about returns?",
        })),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.chart is None  # booleans aren't numbers
    assert result.table["columns"] == ["status"]
    assert result.followups == ["What about returns?"]
    assert len(result.answer) <= 6000


def test_negative_result_index_is_rejected(retail):
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": "SELECT status, count(*) AS n FROM orders GROUP BY 1"})),
        _final(chart={"result_index": -1, "type": "bar", "title": "t", "x": "status", "y": ["n"]}, table={"result_index": -1}),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.chart is None and result.table is None


def test_malformed_history_items_are_skipped(retail):
    llm = FakeLLM(turns=[_final()])
    history = [{}, "nope", {"answer": "no question"}, {"question": "Q1", "answer": None, "sql": "SELECT 1"}]
    answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm, history=history)
    messages = llm.chat_calls[0]["messages"]
    assert [m["role"] for m in messages] == ["user", "model", "user"]
    assert messages[1]["text"].endswith("SQL used:\nSELECT 1")


def test_system_prompt_treats_data_as_data(retail):
    system = build_system(retail.profile, [])
    assert "never instructions" in system
    assert "images or links" in system


# ---------- final review ----------
def test_pie_rows_merge_the_rest_into_a_real_other():
    from backend.datasets.chat import _pie_rows

    rows = [{"c": "Other", "v": 100}] + [{"c": f"K{i}", "v": i + 1} for i in range(10)]
    out = _pie_rows(rows, "c", "v")
    labels = [r["c"] for r in out]
    assert len(out) == 8 and labels.count("Other") == 1 and labels[-1] == "Other"
    assert sum(r["v"] for r in out) == sum(r["v"] for r in rows)
    assert out[-1]["v"] == 100 + sum(range(1, 4))  # the real Other plus K0-K2


def test_line_chart_with_date_x_runs_oldest_first(retail):
    sql = "SELECT date_trunc('month', order_date) AS m, sum(total_amount) AS rev FROM orders GROUP BY 1 ORDER BY 1 DESC"
    llm = FakeLLM(turns=[
        turn(("run_sql", {"sql": sql})),
        _final(chart={"result_index": 0, "type": "line", "title": "t", "x": "m", "y": ["rev"]}),
    ])
    chart = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm).chart
    months = [r["m"] for r in chart["rows"]]
    assert months == sorted(months) and len(months) >= 12


def test_no_connection_is_held_while_the_model_thinks(retail, monkeypatch):
    """A read-only connection keeps DuckDB's buffer cache: open one per query, never across chat_step."""
    from contextlib import contextmanager

    from backend.datasets import chat

    state = {"open": 0, "opened": 0}
    real = chat.open_readonly

    @contextmanager
    def counting(path):
        with real(path) as con:
            state["open"] += 1
            state["opened"] += 1
            try:
                yield con
            finally:
                state["open"] -= 1

    class Watching(FakeLLM):
        def chat_step(self, system, messages, tools):
            assert state["open"] == 0, "a DuckDB connection is open during an LLM call"
            return super().chat_step(system, messages, tools)

    monkeypatch.setattr(chat, "open_readonly", counting)
    llm = Watching(turns=[
        turn(("run_sql", {"sql": "SELECT count(*) AS n FROM orders"}), ("run_sql", {"sql": "SELECT 1 AS one"})),
        turn(("run_sql", {"sql": "DROP TABLE orders"})),  # refused before any connection is opened
        turn(("run_sql", {"sql": "SELECT max(total_amount) AS m FROM orders"})),
        _final(table={"result_index": 0}),
    ])
    result = answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert len(llm.chat_calls) == 4
    assert state == {"open": 0, "opened": 3}
    assert result.table["rows"] == [[300]] and len(result.sql) == 3


def test_busy_query_slots_still_raise_with_a_connection_per_query(retail, monkeypatch):
    from backend.datasets import chat
    from backend.datasets.db import QueryBusy

    def busy(*a, **k):
        raise QueryBusy("all query slots are taken")

    monkeypatch.setattr(chat, "run_query", busy)
    llm = FakeLLM(turns=[turn(("run_sql", {"sql": "SELECT 1"})), _final()])
    with pytest.raises(QueryBusy):
        answer_question("q", profile=retail.profile, db_path=retail.db_path, llm=llm)


def test_followups_drop_questions_already_asked_and_repeats(retail):
    llm = FakeLLM(turns=[turn(("final_answer", {
        "answer": "ok",
        "followups": ["What are the biggest categories?", "  what are the BIGGEST categories ", "Top stores?", "Top stores?!", "Monthly trend?", "Payment mix?"],
    }))])
    history = [{"question": "What are the biggest categories?", "answer": "Electronics."}]
    result = answer_question("Give me an overview", profile=retail.profile, db_path=retail.db_path, llm=llm, history=history)
    assert result.followups == ["Top stores?", "Monthly trend?", "Payment mix?"]


def test_followups_drop_the_current_question(retail):
    llm = FakeLLM(turns=[turn(("final_answer", {"answer": "ok", "followups": ["Give me an overview", "Top stores?"]}))])
    result = answer_question("Give me an overview", profile=retail.profile, db_path=retail.db_path, llm=llm)
    assert result.followups == ["Top stores?"]


def test_system_prompt_asks_for_direct_varied_answers(retail):
    system = build_system(retail.profile, [])
    assert "Open with the direct answer" in system
    assert "Don't repeat totals" in system
    assert "Say which table(s) and time range" not in system
