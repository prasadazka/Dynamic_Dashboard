import pandas as pd
import pytest

from backend.datasets.ingest import RawTable, ingest_files
from backend.datasets.links import norm_key, singular
from backend.datasets.profile import profile_dataset, tokens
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


def test_hr_workbook_link_on_text_code():
    p = _profile(hr_workbook())
    assert [(l.from_table, l.to_table) for l in p.links] == [("employees", "departments")]


def test_no_link_between_unrelated_small_integers():
    a = RawTable("a", "a", "a.csv", pd.DataFrame({"store_id": [1, 2, 3, 1, 2], "sales": [5, 6, 7, 8, 9]}), {"store_id": "storeId", "sales": "sales"}, {})
    b = RawTable("stores", "stores", "s.csv", pd.DataFrame({"store_id": [1, 2, 3], "city": ["x", "y", "z"]}), {"store_id": "storeId", "city": "city"}, {})
    for t in (a, b):
        t.frame["store_id"] = t.frame["store_id"].astype("Int64")
    assert profile_dataset([a, b]).links == []


def test_bare_id_matches_singular_table_name():
    customers = RawTable("customers", "customers", "c.csv", pd.DataFrame({"id": [f"C{i}" for i in range(30)], "name": [f"n{i}" for i in range(30)]}), {"id": "id", "name": "name"}, {})
    orders = RawTable("orders", "orders", "o.csv", pd.DataFrame({"customer_id": [f"C{i % 30}" for i in range(90)], "amount": list(range(90))}), {"customer_id": "customerId", "amount": "amount"}, {})
    links = profile_dataset([orders, customers]).links
    assert [(l.from_table, l.from_column, l.to_table, l.to_column) for l in links] == [("orders", "customer_id", "customers", "id")]
