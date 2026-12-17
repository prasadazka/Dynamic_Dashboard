"""Analytics (insights.py): each analysis on a small dataset with a known answer."""
from __future__ import annotations

import datetime as dt
import math

import duckdb
import numpy as np
import pandas as pd
import pytest

from backend.datasets import insights
from backend.datasets.db import QueryBusy
from backend.datasets.insights import Fact, compute_analytics, compute_analytics_with_facts, fmt_pct, fmt_period, fmt_value, narrate
from backend.datasets.llm import LLMError
from backend.datasets.plan import fallback_plan
from backend.datasets.query import Filter
from backend.tests.conftest import Loaded
from backend.tests.fakes import FakeLLM


def _load(tmp_path, frames: dict[str, pd.DataFrame]) -> Loaded:
    files = [(f"{name}.csv", frame.to_csv(index=False).encode()) for name, frame in frames.items()]
    return Loaded(files, tmp_path)


def _run(data: Loaded, filters=(), plan=None):
    plan = plan or fallback_plan(data.profile)
    with data.connect() as con:
        return compute_analytics(con, data.profile, plan, list(filters))


def _days(start: dt.date, end: dt.date):
    d = start
    while d <= end:
        yield d
        d += dt.timedelta(days=1)


def _monthly_sales() -> pd.DataFrame:
    """Two rows a day (regions A and B) from 1 Jan to 10 Dec 2023, so December is incomplete.
    Revenue per row: Jan 5; Feb-Oct 10; Nov A=2, B=8; Dec 5."""
    rows = []
    for d in _days(dt.date(2023, 1, 1), dt.date(2023, 12, 10)):
        for region in ("A", "B"):
            if d.month == 1 or d.month == 12:
                v = 5
            elif d.month == 11:
                v = 2 if region == "A" else 8
            else:
                v = 10
            rows.append({"orderDate": d.isoformat(), "region": region, "revenue": v})
    return pd.DataFrame(rows)


@pytest.fixture
def monthly(tmp_path):
    return _load(tmp_path, {"sales": _monthly_sales()})


def _trend(result, label_part):
    return next(t for t in result["trends"] if label_part in t["measure"]["label"].lower())


def test_trend_compares_the_last_two_complete_periods_and_flags_a_partial_last(monthly):
    result = _run(monthly)
    assert result["date_column"]["ref"] == "sales.order_date"
    assert result["date_column"]["min"] == "2023-01-01" and result["date_column"]["max"] == "2023-12-10"
    t = _trend(result, "revenue")
    assert t["grain"] == "month"
    assert len(t["points"]) == 12
    assert t["partial_last"] is True
    assert t["change"] == {"from_period": "2023-10-01", "to_period": "2023-11-01", "from": 620, "to": 300, "pct": pytest.approx(-320 / 620, abs=1e-4)}
    assert t["overall"]["from_period"] == "2023-01-01" and t["overall"]["to_period"] == "2023-11-01"
    assert t["overall"]["pct"] == pytest.approx((300 - 310) / 310, abs=1e-4)
    assert t["worst"] == {"period": "2023-11-01", "value": 300}
    assert t["best"]["value"] == 620
    # 3-period moving average, null for the first two points
    assert t["points"][0]["avg"] is None and t["points"][1]["avg"] is None
    assert t["points"][2]["avg"] == pytest.approx((310 + 560 + 620) / 3)
    assert t["seasonality"] is None  # under a year of data at month grain
    assert t["measure"] == {"label": t["measure"]["label"], "agg": "sum", "format": "currency", "currency": None}


def test_trend_with_a_complete_last_period(tmp_path):
    frame = _monthly_sales()
    frame = frame[frame["orderDate"] < "2023-12-01"]
    result = _run(_load(tmp_path, {"sales": frame}))
    t = _trend(result, "revenue")
    assert t["partial_last"] is False
    assert t["change"]["to_period"] == "2023-11-01"


def test_drivers_shares_add_up_to_the_change(monthly):
    result = _run(monthly)
    block = next(d for d in result["drivers"] if "revenue" in d["measure"]["label"].lower() and d["dimension"]["ref"] == "sales.region")
    assert block["from_period"] == "2023-10-01" and block["to_period"] == "2023-11-01" and block["grain"] == "month"
    assert block["total_change"] == -320
    items = {i["value"]: i for i in block["items"]}
    assert items["A"] == {"value": "A", "from": 310, "to": 60, "change": -250, "share": pytest.approx(250 / 320, abs=1e-4)}
    assert items["B"]["change"] == -70
    assert sum(i["share"] for i in block["items"]) == pytest.approx(1)
    assert block["items"][0]["value"] == "A"  # largest change first


def test_a_dimension_whose_values_barely_explain_the_change_is_dropped(tmp_path):
    frame = _monthly_sales()
    frame["half"] = ["x" if i % 4 < 2 else "y" for i in range(len(frame))]  # no relation to the change
    result = _run(_load(tmp_path, {"sales": frame}))
    for block in result["drivers"]:
        assert max(i["share"] for i in block["items"]) >= 0.25


def _weekday_sales() -> pd.DataFrame:
    """One row a day for 10 weeks from Monday 1 Jan 2024: 100 on Mondays, 10 otherwise."""
    days = list(_days(dt.date(2024, 1, 1), dt.date(2024, 3, 10)))
    return pd.DataFrame({"day": [d.isoformat() for d in days], "revenue": [100 if d.weekday() == 0 else 10 for d in days]})


def test_weekday_seasonality(tmp_path):
    result = _run(_load(tmp_path, {"sales": _weekday_sales()}))
    t = _trend(result, "revenue")
    assert t["grain"] == "week"
    s = t["seasonality"]
    assert s["by"] == "weekday" and s["peak"] == "Monday"
    assert s["lift_pct"] == pytest.approx(100 / (160 / 7) - 1, abs=1e-3)
    assert [v["bucket"] for v in s["values"]] == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    assert s["values"][0]["value"] == pytest.approx(100)


def test_month_of_year_seasonality_needs_two_years(tmp_path):
    days = list(_days(dt.date(2022, 1, 1), dt.date(2023, 12, 31)))
    frame = pd.DataFrame({"day": [d.isoformat() for d in days], "revenue": [100 if d.month == 12 else 10 for d in days]})
    t = _trend(_run(_load(tmp_path, {"sales": frame})), "revenue")
    assert t["seasonality"]["by"] == "month" and t["seasonality"]["peak"] == "December"
    assert t["seasonality"]["values"][11] == {"bucket": "Dec", "value": pytest.approx(3100)}


def test_no_seasonality_when_flat(tmp_path):
    days = list(_days(dt.date(2024, 1, 1), dt.date(2024, 3, 10)))
    frame = pd.DataFrame({"day": [d.isoformat() for d in days], "revenue": [10 + (i % 2) for i in range(len(days))]})
    assert _trend(_run(_load(tmp_path, {"sales": frame})), "revenue")["seasonality"] is None


def _category_sales() -> pd.DataFrame:
    amounts = {"Alpha": [10] * 5, "Beta": [10, 10], "Gamma": [10], "Delta": [10], "Eps": [5], "Zeta": [5]}
    return pd.DataFrame([{"category": k, "amount": v} for k, vs in amounts.items() for v in vs])


def test_breakdown_top_share_and_pareto(tmp_path):
    result = _run(_load(tmp_path, {"sales": _category_sales()}))
    block = next(b for b in result["breakdowns"] if b["measure"]["agg"] == "sum")
    assert block["dimension"] == {"ref": "sales.category", "label": "Category"}
    assert block["values_total"] == 6
    assert block["top_share"] == {"top1": pytest.approx(0.5), "top3": pytest.approx(0.8)}
    assert block["pareto_n"] == 3
    assert block["items"][0] == {"value": "Alpha", "amount": 50, "share": pytest.approx(0.5)}
    assert sum(i["share"] for i in block["items"]) == pytest.approx(1)


def _salaries(eng=120, sales=80, ops=100, hr=200) -> pd.DataFrame:
    rows = [("Eng", eng)] * 6 + [("Sales", sales)] * 6 + [("Ops", ops)] * 6 + [("HR", hr)] * 3
    return pd.DataFrame([{"department": d, "salary": s} for d, s in rows])


def test_gaps_ignore_small_groups(tmp_path):
    result = _run(_load(tmp_path, {"staff": _salaries()}))
    gap = next(g for g in result["gaps"] if g["dimension"]["ref"] == "staff.department")
    assert gap["measure"]["agg"] == "avg"
    assert gap["overall"] == pytest.approx(2400 / 21)
    assert gap["high"]["value"] == "Eng" and gap["high"]["n"] == 6  # HR (200) has only 3 rows
    assert gap["low"] == {"value": "Sales", "avg": 80, "n": 6, "diff_pct": pytest.approx(80 / (2400 / 21) - 1, abs=1e-4)}


def test_no_gap_when_groups_are_alike(tmp_path):
    result = _run(_load(tmp_path, {"staff": _salaries(100, 100, 100, 100)}))
    assert result["gaps"] == []


def test_correlation_thresholds(tmp_path):
    n = 30
    x = np.arange(1, n + 1, dtype=float)
    y = 2 * x + np.array([(-1) ** i * 3 for i in range(n)])
    z = np.array([(i * 7) % 11 for i in range(n)], dtype=float)
    w = [float(v) if i < 10 else None for i, v in enumerate(x * 3)]  # only 10 rows with a value
    frame = pd.DataFrame({"visits": x, "orders": y, "noise": z, "partial": w})
    assert abs(np.corrcoef(x, z)[0, 1]) < 0.5
    result = _run(_load(tmp_path, {"web": frame}))
    pairs = {frozenset((c["a"]["ref"], c["b"]["ref"])): c for c in result["correlations"]}
    hit = pairs[frozenset(("web.visits", "web.orders"))]
    assert hit["r"] == pytest.approx(np.corrcoef(x, y)[0, 1], abs=1e-3) and hit["n"] == 30
    assert frozenset(("web.visits", "web.noise")) not in pairs
    assert not any("web.partial" in key for key in pairs)  # n < 20


def _with_ids(amounts) -> pd.DataFrame:
    return pd.DataFrame({"orderId": [f"O{i:04d}" for i in range(len(amounts))], "amount": amounts})


def test_iqr_outliers(tmp_path):
    values = [10 + (i % 10) for i in range(100)] + [1000, 900]
    result = _run(_load(tmp_path, {"orders": _with_ids(values)}))
    out = next(o for o in result["outliers"] if o["column"]["ref"] == "orders.amount")
    q1, med, q3 = np.percentile(values, [25, 50, 75])
    assert out["count"] == 2
    assert out["threshold"] == pytest.approx(q3 + 3 * (q3 - q1))
    assert out["max"] == 1000 and out["median"] == pytest.approx(med)


def test_no_outliers_when_too_many_rows_are_high(tmp_path):
    values = [10] * 50 + [11] * 40 + [1000] * 10  # 10% above the fence: a second cluster, not outliers
    assert _run(_load(tmp_path, {"orders": _with_ids(values)}))["outliers"] == []


def test_analyses_are_skipped_when_their_inputs_are_missing(tmp_path):
    result = _run(_load(tmp_path, {"sales": _category_sales()}))
    assert result["date_column"] is None
    assert result["trends"] == [] and result["drivers"] == []
    assert result["correlations"] == []  # one measure
    (tmp_path / "b").mkdir()
    no_dims = _run(_load(tmp_path / "b", {"orders": _with_ids([1.5, 2.5, 3.5] * 10)}))
    assert no_dims["breakdowns"] == [] and no_dims["gaps"] == []


def test_query_busy_propagates(monthly, monkeypatch):
    def busy(*args, **kwargs):
        raise QueryBusy("all slots taken")

    monkeypatch.setattr(insights, "run_query", busy)
    with pytest.raises(QueryBusy):
        _run(monthly)


def test_a_failing_analysis_is_skipped(monthly, monkeypatch):
    def broken(ctx):
        raise duckdb.Error("boom")

    monkeypatch.setattr(insights, "_trends", broken)
    result = _run(monthly)
    assert result["trends"] == [] and result["drivers"] == []
    assert result["breakdowns"]  # the rest still ran


def test_query_count_is_bounded(retail, caplog):
    import logging

    caplog.set_level(logging.DEBUG, logger="backend.datasets.insights")
    result = _run(retail)
    message = next(r.getMessage() for r in caplog.records if "queries" in r.getMessage())
    used = int(message.split(" queries")[0].split()[-1])
    assert 0 < used <= 40
    assert result["base"] == {"table": "orders", "label": "Orders", "rows": 300}
    assert len(result["insights"]) >= 3


def test_filters_apply_and_a_filtered_dimension_is_not_broken_down(monthly):
    result = _run(monthly, [Filter(column="sales.region", op="in", value=["A"])])
    assert result["filtered"] is True and result["skipped_filters"] == []
    assert result["base"]["rows"] == 344
    assert not any(b["dimension"]["ref"] == "sales.region" for b in result["breakdowns"] + result["drivers"] + result["gaps"])
    t = _trend(result, "revenue")
    assert t["change"]["from"] == 310 and t["change"]["to"] == 60


def test_unreachable_filters_are_reported(retail):
    result = _run(retail, [Filter(column="nowhere.x", op="=", value=["1"])])
    assert result["filtered"] is False and result["skipped_filters"] == ["nowhere.x"]


def test_insights_are_capped_per_kind_and_ranked(retail):
    result = _run(retail)
    kinds = [i["kind"] for i in result["insights"]]
    assert len(kinds) <= 8 and all(kinds.count(k) <= 2 for k in set(kinds))
    for i in result["insights"]:
        assert set(i) == {"id", "kind", "section", "sentiment", "headline", "detail"}
        assert i["sentiment"] in ("positive", "negative", "neutral")


def test_trend_insight_uses_words_and_formatted_numbers(monthly):
    result, facts = _analyse(monthly)
    fact = next(f for f in facts if f.kind == "trend" and "revenue" in f.headline and f.headline.endswith("Nov 2023"))
    assert fact.headline.endswith("fell 51.6% in Nov 2023")
    assert "620 in Oct 2023 to 300 in Nov 2023" in fact.detail
    assert "By region, A accounts for 78.1% of the drop" in fact.detail
    assert fact.sentiment == "negative"


def _analyse(data, filters=()):
    with data.connect() as con:
        return compute_analytics_with_facts(con, data.profile, fallback_plan(data.profile), list(filters))


# ---------- formatting ----------
def test_formatting():
    assert fmt_value(120400, "currency", "USD") == "$120,400"
    assert fmt_value(849.99, "currency", "USD") == "$849.99"
    assert fmt_value(1234567, "currency", "EUR", short=True) == "€1.2M"
    assert fmt_value(34500, "number", None, short=True) == "34.5k"
    assert fmt_value(1234, "number", None, short=True) == "1,234"
    assert fmt_value(1000, "currency", "CHF") == "CHF 1,000"
    assert fmt_value(5000, "currency", "INR") == "₹5,000"
    assert fmt_value(94.26, "percent") == "94.3%"
    assert fmt_value(3.456, "number") == "3.46"
    assert fmt_value(-21700, "currency", "GBP") == "-£21,700"
    assert fmt_pct(-0.18) == "18%" and fmt_pct(0.0971) == "9.7%" and fmt_pct(0.5) == "50%"
    assert fmt_period("2024-11-01", "month") == "Nov 2024"
    assert fmt_period("2024-10-01", "quarter") == "Q4 2024"
    assert fmt_period("2024-01-15", "week") == "week of 15 Jan 2024"
    assert fmt_period("2024-01-15", "day") == "15 Jan 2024"
    assert fmt_period("2024-01-01", "year") == "2024"


# ---------- narrative ----------
def _facts():
    return [
        Fact("f1", "trend", "trends", 0.5, "Revenue fell 18% in Nov 2024", "Revenue went from $120,400 in Oct 2024 to $98,700 in Nov 2024.", "negative"),
        Fact("f2", "concentration", "breakdowns", 0.6, "Category: Electronics makes up 31% of revenue", "By category: the top 3 of 12 make up 62% of revenue.", "neutral"),
        Fact("f3", "gap", "gaps", 0.2, "Department: average salary is 13.9% higher for Engineering than overall", "Average salary is $104,071 in Engineering (14 rows), against $91,360 overall.", "neutral"),
        Fact("f4", "correlation", "correlations", 0.8, "Discount and quantity tend to rise together (r = 0.82)", "Across 980 rows.", "neutral"),
    ]


def _ai(*items):
    return FakeLLM(plan={"insights": [dict(zip(("fact_ids", "headline", "detail", "sentiment"), item)) for item in items]})


def test_narrate_keeps_insights_whose_numbers_come_from_the_facts():
    llm = _ai(
        (["f1"], "Revenue dropped 18% in November", "Revenue slipped from $120.4k to $98,700.", "negative"),
        (["f2"], "Electronics leads with 31%", "The top 3 categories make up 62% of revenue.", "neutral"),
        (["f3", "f2"], "Engineering pays 13.9% above average", "Average salary $104,071 vs $91,360.", "neutral"),
        (["f4"], "Discounts go with bigger orders", "A strong link (r = 0.82) across 980 rows.", "positive"),
    )
    out = narrate(llm, _facts(), {"title": "Shop", "domain": "Retail"})
    assert [i["id"] for i in out] == ["i1", "i2", "i3", "i4"]
    assert out[0] == {"id": "i1", "kind": "trend", "section": "trends", "sentiment": "negative", "headline": "Revenue dropped 18% in November", "detail": "Revenue slipped from $120.4k to $98,700."}
    assert out[2]["kind"] == "gap" and out[2]["section"] == "gaps"
    assert len(llm.json_calls) == 1
    assert "f1" in llm.json_calls[0][1] and "$120,400" in llm.json_calls[0][1]


def test_narrate_drops_invented_numbers_and_unknown_facts():
    llm = _ai(
        (["f1"], "Revenue fell 25% in November", "Revenue went from $120,400 to $98,700.", "negative"),  # 25 is invented
        (["f9"], "Something", "Nothing.", "neutral"),  # no such fact
        ([], "No source", "Nothing.", "neutral"),
        (["f2"], "Electronics leads with 31%", "Top 3 make up 62%.", "neutral"),
        (["f3"], "Engineering pays 13.9% more", "$104,071 vs $91,360.", "neutral"),
        (["f4"], "Discounts go with bigger orders", "r = 0.82 across 980 rows.", "neutral"),
    )
    out = narrate(llm, _facts(), {"title": "Shop", "domain": "Retail"})
    assert [i["headline"] for i in out] == ["Electronics leads with 31%", "Engineering pays 13.9% more", "Discounts go with bigger orders"]


def test_narrate_returns_none_when_fewer_than_three_survive_or_the_ai_fails():
    llm = _ai(
        (["f1"], "Revenue fell 40%", "Made up.", "negative"),
        (["f2"], "Electronics leads with 31%", "Top 3 make up 62%.", "neutral"),
        (["f3"], "Engineering pays 13.9% more", "$104,071 vs $91,360.", "neutral"),
    )
    assert narrate(llm, _facts(), {"title": "Shop", "domain": "Retail"}) is None
    assert narrate(FakeLLM(fail=LLMError("down")), _facts(), {"title": "Shop", "domain": "Retail"}) is None
    assert narrate(FakeLLM(plan={"unexpected": 1}), _facts(), {"title": "Shop", "domain": "Retail"}) is None


def test_number_tokens_normalise_currency_suffixes_and_separators():
    allowed = insights._allowed_numbers(["Revenue went from $120,400 in Oct 2024 (34.5k orders), 18.0% down, r = 0.82"])
    for ok in ("$120.4k", "120,400", "34,500", "34.5k", "18%", "0.82", "2024", "€120,400", "no numbers"):
        assert insights._supported(ok, allowed), ok
    for bad in ("$120,500", "19%", "35k", "1.2M"):
        assert not insights._supported(bad, allowed), bad
    assert math.isfinite(1.0)


# ---------- sense checks found on the samples ----------
def test_one_date_per_row_trends_only_the_row_count(tmp_path):
    """Hire dates: salary or tenure by hire year describes cohorts, not change over time."""
    rng = np.random.default_rng(3)
    days = sorted(rng.choice(3300, size=60, replace=False))
    frame = pd.DataFrame({
        "employeeId": [f"E{i:03d}" for i in range(60)],
        "hireDate": [(dt.date(2015, 1, 1) + dt.timedelta(days=int(d))).isoformat() for d in days],
        "department": [["Eng", "Sales", "Ops"][i % 3] for i in range(60)],
        "salary": rng.integers(40000, 140000, 60),
        "tenure": rng.uniform(1, 10, 60).round(1),
    })
    result = _run(_load(tmp_path, {"staff": frame}))
    assert [t["measure"]["agg"] for t in result["trends"]] == ["count"]


def test_a_daily_series_is_trended_in_full(tmp_path):
    t = _run(_load(tmp_path, {"sales": _weekday_sales()}))["trends"]
    assert any(x["measure"]["agg"] == "sum" for x in t)


def test_headlines_name_the_dimension_of_a_value(monthly, tmp_path):
    _, facts = _analyse(monthly)
    drivers = [f for f in facts if f.kind == "driver"]
    assert drivers and all(f.headline.startswith("Region: ") for f in drivers)
    assert drivers[0].headline == "Region: A drove 78.1% of the drop in total revenue"
    _, facts = _analyse(_load(tmp_path, {"staff": _salaries()}))
    gap = next(f for f in facts if f.kind == "gap")
    assert gap.headline == "Department: average salary is 30% lower for Sales than overall"
    assert gap.detail.startswith("Average salary is 80 for Sales (6 rows)")


def test_narrate_is_told_to_name_the_dimension_of_a_value():
    llm = _ai(*[([f"f{i}"], "x", "y", "neutral") for i in range(1, 5)])
    narrate(llm, _facts(), {"title": "Shop", "domain": "Retail"})
    system = llm.json_calls[0][0]
    assert "dimension" in system and "Attrition risk: Low" in system


def test_driver_beyond_the_total_change_is_not_told_as_a_share(monthly):
    """A value that moved more than the total (others offset it) gets no 'drove 240%' sentence."""
    result, facts = _analyse(monthly)
    for f in facts:
        if f.kind == "driver":
            share = float(f.headline.split(" drove ")[1].split("%")[0])
            assert share <= 100


def test_mirrored_dimensions_give_one_fact(tmp_path):
    frame = _salaries()
    frame["site"] = frame["department"].map({"Eng": "S1", "Sales": "S2", "Ops": "S3", "HR": "S4"})  # same split
    result, facts = _analyse(_load(tmp_path, {"staff": frame}))
    assert len({g["dimension"]["ref"] for g in result["gaps"]}) == 2  # both shown in the section
    assert len([f for f in facts if f.kind == "gap" and "average salary" in f.headline]) == 1


def test_three_value_concentration_lists_the_values(tmp_path):
    frame = pd.DataFrame({"orderId": [f"O{i}" for i in range(10)], "store": ["A"] * 6 + ["B"] * 3 + ["C"], "amount": [10] * 10})
    _, facts = _analyse(_load(tmp_path, {"sales": frame}))
    fact = next(f for f in facts if f.kind == "concentration" and "total amount" in f.headline)
    assert fact.headline == "Store: A makes up 60% of total amount"
    assert fact.detail == "By store: A 60%, B 30%, C 10%."
