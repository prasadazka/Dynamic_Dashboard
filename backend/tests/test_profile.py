import numpy as np
import pandas as pd
import pytest

from backend.datasets.ingest import RawTable, ingest_files
from backend.datasets.links import norm_key, singular
from backend.datasets.profile import profile_column, profile_dataset, tokens
from backend.tests.fixtures import SAMPLE_FILES, hr_workbook, messy_workbook, retail_workbook, sample_file


def _profile(*files):
    return profile_dataset(ingest_files(list(files)).tables)


def _roles(table):
    return {c.name: c.role for c in table.columns}


def test_tokens():
    assert tokens("clickThroughRate") == ["click", "through", "rate"]
    assert tokens("total_amount") == ["total", "amount"]


def test_hr_sample_roles_and_hints():
    t = _profile(sample_file("hr_employee_data.csv")).tables[0]
    roles = _roles(t)
    assert roles["employee_id"] == "id"
    assert roles["hire_date"] == "date"
    assert roles["department"] == "dimension"
    assert roles["salary"] == "measure"
    assert roles["attrition_risk"] == "dimension"
    assert t.column("salary").hint == "currency"
    assert t.column("performance").hint == "rating"
    dept = t.column("department")
    assert dept.top_values[0]["count"] >= dept.top_values[-1]["count"]


def test_unique_labels_are_dimensions_but_unique_codes_are_ids():
    health = _profile(sample_file("healthcare_patient_data.csv")).tables[0]
    assert health.column("diagnosis").role == "dimension"
    assert health.column("patient_name").role == "dimension"
    logistics = _profile(sample_file("logistics_shipment_data.csv")).tables[0]
    assert logistics.column("vehicle").role == "id"  # 49 distinct codes like "Truck-101" in 50 rows
    finance = _profile(sample_file("finance_banking_data.csv")).tables[0]
    assert finance.column("transaction_id").role == "id"


def test_marketing_percent_hints():
    t = _profile(sample_file("marketing_campaign_data.csv")).tables[0]
    assert t.column("click_through_rate").hint == "percent"
    assert t.column("spend").hint == "currency"
    assert t.column("channel").role == "dimension"


@pytest.mark.parametrize("name", SAMPLE_FILES)
def test_every_sample_has_measures_and_dimensions(name):
    t = _profile(sample_file(name)).tables[0]
    roles = set(_roles(t).values())
    assert "measure" in roles
    assert "dimension" in roles
    assert t.rows == 50


def test_messy_values_hints_win():
    t = _profile(messy_workbook()).tables[0]
    assert t.column("sales").hint == "currency"
    assert t.column("margin").hint == "percent"
    assert t.column("sales").min == 640.25


def test_norm_key_and_singular():
    assert norm_key("customer_id") == norm_key("CustomerID") == norm_key("customerKey") == "customer#"
    assert norm_key("id") == "#"
    assert singular("customers") == "customer"
    assert singular("categories") == "category"


def test_retail_workbook_links():
    p = _profile(retail_workbook())
    got = {(l.from_table, l.from_column, l.to_table, l.to_column) for l in p.links}
    assert got == {
        ("orders", "customer_id", "customers", "customer_id"),
        ("orders", "product_id", "products", "product_id"),
    }
    assert all(l.coverage == 1.0 for l in p.links)
    orders = p.table("orders")
    assert orders.column("customer_id").role == orders.column("product_id").role == "id"  # join keys, though < 50 distinct


def test_hr_workbook_link_on_text_code():
    p = _profile(hr_workbook())
    assert [(l.from_table, l.to_table) for l in p.links] == [("employees", "departments")]


def _table(name, **cols):
    frame = pd.DataFrame(cols)
    for c in frame.columns:
        if pd.api.types.is_integer_dtype(frame[c]) and not pd.api.types.is_bool_dtype(frame[c]):
            frame[c] = frame[c].astype("Int64")
    return RawTable(name, name, f"{name}.csv", frame, {c: c for c in frame.columns}, {})


def _links(*tables):
    return [(l.from_table, l.from_column, l.to_table, l.to_column) for l in profile_dataset(list(tables)).links]


def test_same_named_small_integer_keys_link():
    a = RawTable("a", "a", "a.csv", pd.DataFrame({"store_id": [1, 2, 3, 1, 2], "sales": [5, 6, 7, 8, 9]}), {"store_id": "storeId", "sales": "sales"}, {})
    b = RawTable("stores", "stores", "s.csv", pd.DataFrame({"store_id": [1, 2, 3], "city": ["x", "y", "z"]}), {"store_id": "storeId", "city": "city"}, {})
    for t in (a, b):
        t.frame["store_id"] = t.frame["store_id"].astype("Int64")
    assert _links(a, b) == [("a", "store_id", "stores", "store_id")]
    assert profile_dataset([a, b]).table("a").column("store_id").role == "id"


@pytest.mark.parametrize("left, right", [
    (("a", "quantity", [1, 2, 3, 1, 2]), ("stores", "id", [1, 2, 3])),
    (("a", "rank", [1, 2, 3, 1, 2]), ("b", "level", [1, 2, 3])),
    (("a", "level", [1, 2, 3, 1, 2]), ("b", "level", [1, 2, 3])),
    (("a", "store_id", [1, 2, 3, 1, 2]), ("stores", "id", [1, 2, 3])),  # table-name route keeps the minimum
])
def test_no_link_between_unrelated_small_integers(left, right):
    a = _table(left[0], **{left[1]: left[2], "sales": [5, 6, 7, 8, 9]})
    b = _table(right[0], **{right[1]: right[2], "city": ["x", "y", "z"]})
    assert _links(a, b) == []


def test_index_column_is_not_a_link_target():
    rng = np.random.default_rng(2)
    customers = pd.DataFrame({"customer_id": np.arange(1, 51), "name": [f"n{i}" for i in range(50)]})
    orders = pd.DataFrame({"order_id": np.arange(1, 501), "customer_id": rng.integers(1, 51, 500), "amount": rng.uniform(1, 100, 500).round(2)})
    files = [("customers.csv", customers.to_csv().encode()), ("orders.csv", orders.to_csv(index=False).encode())]
    assert _links(*ingest_files(files).tables) == [("orders", "customer_id", "customers", "customer_id")]


def test_one_link_per_column_and_table_prefers_exact_name():
    customers = _table("customers", id=[f"C{i}" for i in range(30)], customer_id=[f"C{i}" for i in range(30)])
    orders = _table("orders", customer_id=[f"C{i % 30}" for i in range(90)], amount=list(range(90)))
    assert _links(customers, orders) == _links(orders, customers) == [("orders", "customer_id", "customers", "customer_id")]


def test_measures_are_not_link_targets():
    rng = np.random.default_rng(1)
    prices = np.round(rng.uniform(5, 500, 40), 2)
    products = _table("products", product_id=[f"P{i:03}" for i in range(40)], unit_price=prices, stock=np.arange(100, 140))
    pick = rng.integers(0, 40, 1000)
    lines = _table("order_lines", product_id=[f"P{i:03}" for i in pick], unit_price=prices[pick], stock=np.arange(100, 140)[pick])
    assert _links(lines, products) == [("order_lines", "product_id", "products", "product_id")]


def test_duplicate_target_key_is_not_a_link():
    ids = [f"C{i:03}" for i in range(100)]
    ids[99] = "C000"
    customers = _table("customers", customer_id=ids, region=["N", "S"] * 50)
    orders = _table("orders", customer_id=[f"C{i % 99:03}" for i in range(1000)], amount=[1.0] * 1000)
    assert _links(orders, customers) == []


@pytest.mark.parametrize("name, values, role, hint", [
    ("salary_per_year", list(range(40000, 40200)), "measure", "currency"),
    ("year_to_date_revenue", list(range(1000, 1200)), "measure", "currency"),
    ("fiscal_year", [2020 + i % 5 for i in range(200)], "dimension", None),
    ("year_built", [1900 + i % 120 for i in range(200)], "dimension", None),
    ("year_founded", [1950 + i % 70 for i in range(200)], "dimension", None),
    ("year_of_birth", [1950 + i % 50 for i in range(200)], "dimension", None),
    ("year_of_birth", [1950.0 + i % 50 for i in range(200)], "dimension", None),  # whole-number floats
    ("year_built", [1890 + i % 120 for i in range(200)], "measure", None),  # values outside 1900..2100
    ("revenue_per_year", [1900 + i for i in range(200)], "measure", "currency"),
    ("zip", list(range(10000, 10200)), "id", None),
    ("zipcode", list(range(10000, 10200)), "id", None),
    ("pincode", list(range(560000, 560200)), "id", None),
    ("postal", list(range(10000, 10200)), "id", None),
    ("phone", list(range(2000000000, 2000000200)), "id", None),
    ("mobile", list(range(9000000000, 9000000200)), "id", None),
    ("fax", list(range(2000000000, 2000000200)), "id", None),
    ("zip", [10001 + i % 6 for i in range(200)], "dimension", None),
    ("store_no", [1 + i % 8 for i in range(1000)], "dimension", None),
    ("country_code", ["US", "IN", "GB", "DE"] * 250, "dimension", None),
    ("currency_code", ["USD", "INR"] * 500, "dimension", None),
    ("customer_id", [f"C{i}" for i in range(200)], "id", None),
    ("credit_score", [300 + i * 2 for i in range(200)], "measure", "rating"),
    ("unit_sales", [1 + i % 40 for i in range(200)], "measure", None),
    ("units_sold", [1 + i % 40 for i in range(200)], "measure", None),
    ("sales_qty", [1 + i % 40 for i in range(200)], "measure", None),
    ("unit_price", [1.5 + i for i in range(200)], "measure", "currency"),
    ("cost_center", [4100, 4200, 4300, 5100] * 50, "dimension", None),
    ("change_pct", [-20.0 + i * 0.25 for i in range(200)], "measure", "percent"),
    ("discount_percent", [i * 0.1 for i in range(200)], "measure", "percent"),
    ("conversion_rate", [i * 0.1 for i in range(200)], "measure", "percent"),
    ("growth_rate", [-5.0 + i * 0.1 for i in range(200)], "measure", None),
    ("hourly_rate", [15.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("daily_rate", [50.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("pay_rate", [15.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("wage_rate", [15.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("day_rate", [50.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("billing_rate", [50.0 + i * 0.25 for i in range(200)], "measure", "currency"),
    ("exchange_rate", [70.0 + i * 0.1 for i in range(200)], "measure", None),
    ("fx_rate", [70.0 + i * 0.1 for i in range(200)], "measure", None),
])
def test_column_roles_and_hints(name, values, role, hint):
    s = pd.Series(values, dtype="Int64" if isinstance(values[0], int) else None)
    c = profile_column(name, name, s)
    assert (c.role, c.hint) == (role, hint)


@pytest.mark.parametrize("name, values, role", [
    ("campaign_name", [f"Campaign Launch Item {i:03d}" for i in range(50)], "dimension"),  # unique, ~24 chars, a label
    ("notes", [f"customer called about the late delivery {i}" for i in range(50)], "text"),  # unique, ~42 chars
    ("comment", [f"late box {i} was dented" for i in range(50)], "text"),  # unique, ~22 chars, a sentence
])
def test_unique_labels_vs_free_text(name, values, role):
    assert profile_column(name, name, pd.Series(values, dtype="str")).role == role


def test_marketing_campaign_name_is_a_dimension():
    t = _profile(sample_file("marketing_campaign_data.csv")).tables[0]
    assert t.column("campaign_name").role == "dimension"


def test_bare_id_matches_singular_table_name():
    customers = RawTable("customers", "customers", "c.csv", pd.DataFrame({"id": [f"C{i}" for i in range(30)], "name": [f"n{i}" for i in range(30)]}), {"id": "id", "name": "name"}, {})
    orders = RawTable("orders", "orders", "o.csv", pd.DataFrame({"customer_id": [f"C{i % 30}" for i in range(90)], "amount": list(range(90))}), {"customer_id": "customerId", "amount": "amount"}, {})
    links = profile_dataset([orders, customers]).links
    assert [(l.from_table, l.from_column, l.to_table, l.to_column) for l in links] == [("orders", "customer_id", "customers", "id")]


def _csv(name: str, df: pd.DataFrame):
    return name, df.to_csv(index=False).encode()


def test_currency_code_from_symbols():
    df = pd.DataFrame({
        "orderId": [f"O{i:03d}" for i in range(30)],
        "amount": [f"€{10 + i}.50" for i in range(30)],
        "fee": [f"${i}" if i % 2 else f"€{i}" for i in range(30)],  # mixed symbols
        "price": [10.0 + i for i in range(30)],  # currency by name only, no symbol
        "margin": [f"{i}%" for i in range(30)],
    })
    t = _profile(_csv("sales.csv", df)).tables[0]
    assert (t.column("amount").hint, t.column("amount").currency) == ("currency", "EUR")
    assert (t.column("fee").hint, t.column("fee").currency) == ("currency", None)
    assert (t.column("price").hint, t.column("price").currency) == ("currency", None)
    assert (t.column("margin").hint, t.column("margin").currency) == ("percent", None)
    assert t.column("order_id").currency is None


def test_currency_code_needs_a_currency_measure():
    from backend.datasets.convert import coerce_series

    s, hint = coerce_series(pd.Series(["$5", "$7", "$9"] * 10))
    assert profile_column("amount", "amount", s, hint).currency == "USD"
    assert profile_column("amount", "amount", s).currency is None  # no value hint: no code
