import pytest

from backend.datasets.execute import execute_dashboard, filter_options
from backend.datasets.llm import LLMError
from backend.datasets.plan import PLAN_SCHEMA, build_plan_prompt, fallback_plan, plan_dashboard, validate_plan
from backend.datasets.query import Filter
from backend.tests.fakes import FakeLLM
from backend.tests.fixtures import SAMPLE_FILES

GOOD_PLAN = {
    "title": "Sales Overview",
    "domain": "Retail",
    "summary": "300 orders in 2024.",
    "kpis": [
        {"label": "Revenue", "query": {"base": "orders", "measures": [{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}]}, "format": "currency", "trend": {"column": "orders.order_date", "grain": "month"}},
        {"label": "Orders", "query": {"base": "orders", "measures": [{"agg": "count", "as": "orders"}]}},
        {"label": "Bad KPI", "query": {"base": "orders", "measures": [{"agg": "sum", "column": "orders.status", "as": "x"}]}},
    ],
    "charts": [
        {"title": "Revenue by month", "type": "line", "query": {"base": "orders", "measures": [{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}], "group_by": [{"column": "orders.order_date", "grain": "month"}]}},
        {"title": "Revenue by region", "type": "bar", "query": {"base": "orders", "measures": [{"agg": "sum", "column": "orders.total_amount", "as": "revenue"}], "group_by": [{"column": "customers.region"}], "limit": 40}},
        {"title": "Orders by category and status", "type": "stacked_bar", "query": {"base": "orders", "measures": [{"agg": "count", "as": "orders"}], "group_by": [{"column": "products.category"}, {"column": "orders.status"}]}},
        {"title": "Orders by product", "type": "pie", "query": {"base": "orders", "measures": [{"agg": "count", "as": "orders"}], "group_by": [{"column": "products.product_name"}]}},
        {"title": "Broken pie", "type": "pie", "query": {"base": "orders", "measures": [{"agg": "count", "as": "n"}]}},
    ],
    "filters": ["customers.region", "orders.order_date", "orders.total_amount", "nope.x"],
}


def test_validate_keeps_good_items_and_drops_bad_ones(retail):
    plan, dropped = validate_plan(GOOD_PLAN, retail.profile)
    assert [k.label for k in plan.kpis] == ["Revenue", "Orders"]
    assert [c.title for c in plan.charts] == ["Revenue by month", "Revenue by region", "Orders by category and status", "Orders by product"]
    assert len(dropped) == 2
    assert dropped[0].startswith("KPI 'Bad KPI'")
    assert plan.charts[1].query.limit == 12  # bar cap
    assert plan.filters == ["customers.region", "orders.order_date"]


def test_execute_matches_pandas(retail):
    plan, _ = validate_plan(GOOD_PLAN, retail.profile)
    with retail.connect() as con:
        result = execute_dashboard(con, retail.profile, plan)
    orders = retail.frames["orders"]
    revenue = result["kpis"][0]
    assert revenue["value"] == pytest.approx(orders["total_amount"].sum())
    assert revenue["format"] == "currency"
    monthly = orders.groupby(orders["order_date"].dt.to_period("M"))["total_amount"].sum()
    assert revenue["trend"]["latest"] == pytest.approx(monthly.iloc[-1])
    assert revenue["trend"]["previous"] == pytest.approx(monthly.iloc[-2])
    assert result["kpis"][1]["value"] == 300

    line, bar, stacked, pie = result["charts"]
    assert line["x"] == "order_date_month" and len(line["rows"]) == 12
    assert {r["region"] for r in bar["rows"]} == {"North", "South", "East", "West"}
    assert stacked["series"] and all("category" in r for r in stacked["rows"])
    assert len(pie["rows"]) == 8 and pie["rows"][-1]["product_name"] == "Other"
    assert sum(r["orders"] for r in pie["rows"]) == 300


def test_filters_apply_and_report(retail):
    plan, _ = validate_plan(GOOD_PLAN, retail.profile)
    flt = [Filter(column="customers.region", op="in", value=["North"])]
    with retail.connect() as con:
        result = execute_dashboard(con, retail.profile, plan, flt)
    orders, customers = retail.frames["orders"], retail.frames["customers"]
    north = orders.merge(customers, on="customer_id").query("region == 'North'")
    assert result["kpis"][0]["value"] == pytest.approx(north["total_amount"].sum())
    assert result["kpis"][0]["filtered"] is True


def test_filter_options(retail):
    plan, _ = validate_plan(GOOD_PLAN, retail.profile)
    with retail.connect() as con:
        opts = filter_options(con, retail.profile, plan)
    assert opts[0]["kind"] == "dimension" and sorted(opts[0]["options"]) == ["East", "North", "South", "West"]
    assert opts[1]["kind"] == "date" and opts[1]["min"] <= opts[1]["max"]


@pytest.mark.parametrize("name", SAMPLE_FILES)
def test_fallback_plan_works_for_every_sample(load, name):
    data = load(name)
    plan = fallback_plan(data.profile)
    assert len(plan.kpis) >= 3
    assert len(plan.charts) >= 3
    with data.connect() as con:
        result = execute_dashboard(con, data.profile, plan)
    assert not [k for k in result["kpis"] if "error" in k]
    assert not [c for c in result["charts"] if "error" in c]
    assert result["kpis"][0]["value"] == 50


def test_fallback_choices(retail, load):
    plan = fallback_plan(retail.profile)
    assert plan.kpis[1].label == "Total Amount"  # money column first, no "Total Total"
    titles = " | ".join(c.title for c in plan.charts)
    assert "by Region" in titles and "by Segment" in titles  # dimensions from the linked customers sheet
    hr = fallback_plan(load("hr_employee_data.csv").profile)
    labels = [k.label for k in hr.kpis]
    assert "Average Tenure" in labels and "Total Salary" in labels


def test_plan_dashboard_uses_llm_and_notes_drops(retail):
    llm = FakeLLM(plan=GOOD_PLAN)
    plan, notes = plan_dashboard(retail.profile, llm)
    assert plan.title == "Sales Overview"
    assert any("Bad KPI" in n for n in notes)
    system, prompt = llm.json_calls[0]
    assert "orders.customer_id -> customers.customer_id" in prompt


def test_plan_dashboard_falls_back_when_llm_fails(retail):
    plan, notes = plan_dashboard(retail.profile, FakeLLM(fail=LLMError("down")))
    assert plan.title == "Orders overview"
    assert "unavailable" in notes[0]


def test_plan_dashboard_fills_thin_plans(retail):
    thin = {**GOOD_PLAN, "kpis": GOOD_PLAN["kpis"][2:], "charts": GOOD_PLAN["charts"][:1]}
    plan, notes = plan_dashboard(retail.profile, FakeLLM(plan=thin))
    assert len(plan.charts) >= 3
    assert len(plan.kpis) >= 2


def test_prompt_and_schema_shape(retail):
    prompt = build_plan_prompt(retail.profile)
    assert 'orders.total_amount "totalAmount": number measure currency' in prompt
    assert set(PLAN_SCHEMA["required"]) == {"title", "domain", "summary", "kpis", "charts", "filters"}


def test_fallback_grain_and_headline_measure(load, retail):
    sales = fallback_plan(load("retail_sales_data.csv").profile)
    assert sales.kpis[1].label == "Total Amount"
    hr = fallback_plan(load("hr_employee_data.csv").profile)
    line = next(c for c in hr.charts if c.type == "line")
    assert line.query.group_by[0].grain == "year"  # 50 hires over ~10 years
    assert all(k.trend is None for k in hr.kpis)  # sparse dates: no misleading trends
    monthly = fallback_plan(retail.profile)
    assert monthly.kpis[0].trend.grain == "month"


def test_percent_ratios_are_shown_as_percentages(retail):
    refunded_share = {"agg": "ratio", "numerator": {"agg": "sum", "column": "orders.quantity"}, "denominator": {"agg": "sum", "column": "orders.quantity"}, "as": "share"}
    raw = {
        "title": "t", "domain": "d", "summary": "", "filters": [],
        "kpis": [
            {"label": "Share", "format": "percent", "query": {"base": "orders", "measures": [refunded_share]}},
            {"label": "Share raw", "format": "number", "query": {"base": "orders", "measures": [refunded_share]}},
        ],
        "charts": [{"title": "Share by region", "type": "bar", "format": "percent", "query": {"base": "orders", "measures": [refunded_share], "group_by": [{"column": "customers.region"}]}}],
    }
    plan, dropped = validate_plan(raw, retail.profile)
    assert not dropped
    with retail.connect() as con:
        result = execute_dashboard(con, retail.profile, plan)
    assert result["kpis"][0]["value"] == pytest.approx(100.0)  # 1.0 shown as 100%
    assert result["kpis"][1]["value"] == pytest.approx(1.0)
    assert all(r["share"] == pytest.approx(100.0) for r in result["charts"][0]["rows"])


def test_flat_ratio_fields_from_gemini_are_accepted(retail):
    flat = {"agg": "ratio", "numerator_agg": "sum", "numerator_column": "orders.total_amount", "denominator_agg": "count", "as": "avg_order"}
    raw = {"title": "t", "domain": "d", "summary": "", "filters": [], "charts": [],
           "kpis": [{"label": "Average order", "query": {"base": "orders", "measures": [flat]}}]}
    plan, dropped = validate_plan(raw, retail.profile)
    assert not dropped
    m = plan.kpis[0].query.measures[0]
    assert (m.numerator.agg, m.numerator.column, m.denominator.agg, m.denominator.column) == ("sum", "orders.total_amount", "count", None)
    with retail.connect() as con:
        value = execute_dashboard(con, retail.profile, plan)["kpis"][0]["value"]
    assert value == pytest.approx(retail.frames["orders"]["total_amount"].mean())
    ratio = PLAN_SCHEMA["properties"]["kpis"]["items"]["properties"]["query"]["properties"]["measures"]["items"]["properties"]
    assert "numerator" not in ratio and {"numerator_agg", "numerator_column", "denominator_agg", "denominator_column"} <= set(ratio)


def test_two_measure_kpi_becomes_a_ratio(retail):
    raw = {"title": "t", "domain": "d", "summary": "", "filters": [], "charts": [], "kpis": [
        {"label": "Revenue per unit", "query": {"base": "orders", "measures": [
            {"agg": "sum", "column": "orders.total_amount", "as": "revenue"},
            {"agg": "sum", "column": "orders.quantity", "as": "units"}]}},
        {"label": "Half ratio", "query": {"base": "orders", "measures": [
            {"agg": "ratio", "numerator_agg": "sum", "numerator_column": "orders.total_amount", "as": "r"},
            {"agg": "sum", "column": "orders.quantity", "as": "units"}]}},
    ]}
    plan, dropped = validate_plan(raw, retail.profile)
    assert not dropped
    orders = retail.frames["orders"]
    with retail.connect() as con:
        values = [k["value"] for k in execute_dashboard(con, retail.profile, plan)["kpis"]]
    assert values == pytest.approx([orders["total_amount"].sum() / orders["quantity"].sum()] * 2)
