import pytest

from backend.datasets.chat import answer_question, build_system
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
