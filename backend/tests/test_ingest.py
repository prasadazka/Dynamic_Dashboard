import pandas as pd
import pytest

from backend.datasets.ingest import IngestError, ingest_files, sql_name
from backend.tests.fixtures import SAMPLE_FILES, messy_workbook, retail_workbook, sample_file


def test_sql_name():
    assert sql_name("Order Lines", "t") == "order_lines"
    assert sql_name("customerId", "t") == "customer_id"
    assert sql_name("2024 Sales", "t") == "t_2024_sales"
    assert sql_name("???", "fallback") == "fallback"


@pytest.mark.parametrize("name", SAMPLE_FILES)
def test_every_sample_csv_becomes_one_typed_table(name):
    result = ingest_files([sample_file(name)])
    assert len(result.tables) == 1
    table = result.tables[0]
    assert len(table.frame) == 50
    assert table.frame.shape[1] >= 8
    numeric = [c for c in table.frame.columns if pd.api.types.is_numeric_dtype(table.frame[c])]
    assert numeric, "expected at least one numeric column"


def test_sample_types_and_labels():
    table = ingest_files([sample_file("hr_employee_data.csv")]).tables[0]
    f = table.frame
    assert pd.api.types.is_datetime64_any_dtype(f["hire_date"])
    assert str(f["salary"].dtype) == "Int64"
    assert table.labels["hire_date"] == "hireDate"
    assert table.name == "hr_employee_data"


def test_workbook_sheets_become_tables():
    result = ingest_files([retail_workbook()])
    assert [t.name for t in result.tables] == ["orders", "customers", "products"]
    orders = result.tables[0]
    assert len(orders.frame) == 300
    assert pd.api.types.is_datetime64_any_dtype(orders.frame["order_date"])
    assert orders.source == "retail_orders.xlsx › Orders"


def test_messy_workbook():
    result = ingest_files([messy_workbook()])
    assert [t.name for t in result.tables] == ["report"]
    report = result.tables[0]
    assert list(report.frame.columns) == ["region", "sales", "margin", "date"]
    assert report.frame["sales"].tolist() == [1250.0, 980.5, 2100.0, 640.25]
    assert report.hints == {"sales": "currency", "margin": "percent"}
    assert pd.api.types.is_datetime64_any_dtype(report.frame["date"])
    assert result.warnings == ["messy.xlsx › Notes skipped: no table found."]


def test_duplicate_headers_are_numbered():
    data = b"a,a,b\n1,2,3\n4,5,6\n"
    table = ingest_files([("dupes.csv", data)]).tables[0]
    assert list(table.frame.columns) == ["a", "a_2", "b"]


def test_semicolon_csv():
    data = "city;sales\nParis;10\nRome;20\n".encode()
    table = ingest_files([("eu.csv", data)]).tables[0]
    assert table.frame["sales"].tolist() == [10, 20]


def test_same_sheet_name_in_two_files_gets_file_prefix():
    _, data = retail_workbook()
    result = ingest_files([("a.xlsx", data), ("b.xlsx", data)])
    names = [t.name for t in result.tables]
    assert names[:3] == ["orders", "customers", "products"]
    assert names[3:] == ["b_orders", "b_customers", "b_products"]


@pytest.mark.parametrize(
    "files, message",
    [
        ([], "No files"),
        ([("old.xls", b"x")], "save it as .xlsx"),
        ([("notes.txt", b"x")], "not supported"),
        ([("empty.csv", b"")], "is empty"),
        ([("bad.xlsx", b"not a zip")], "valid Excel"),
        ([("one.csv", b"just one column\nvalue\n")], "No tables"),
    ],
)
def test_rejected_uploads(files, message):
    with pytest.raises(IngestError, match=message):
        ingest_files(files)


def test_row_limit():
    data = ("a,b\n" + "1,2\n" * 11).encode()
    with pytest.raises(IngestError, match="limit is 10"):
        ingest_files([("big.csv", data)], max_rows=10)
