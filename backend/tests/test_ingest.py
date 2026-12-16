import datetime as dt
import io
import zipfile

import pandas as pd
import pytest
from openpyxl import Workbook

from backend.datasets import ingest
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


# --- limits, parsing robustness, header detection, encodings --------------------------------


def _xlsx(*sheets, name="w.xlsx", hidden=()):
    """sheets: (title, rows) pairs. Titles in `hidden` get sheet_state 'hidden' / 'veryHidden'."""
    wb = Workbook()
    wb.remove(wb.active)
    for title, rows in sheets:
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append(row)
    for i, title in enumerate(hidden):
        wb[title].sheet_state = ("hidden", "veryHidden")[i % 2]
    buf = io.BytesIO()
    wb.save(buf)
    return name, buf.getvalue()


def _csv(text, name="t.csv", encoding="utf-8"):
    return name, text.encode(encoding)


def test_xlsx_uncompressed_size_is_capped_before_parsing(monkeypatch):
    monkeypatch.setattr(ingest, "XLSX_MAX_UNCOMPRESSED", 20_000)
    monkeypatch.setattr(ingest.pd, "ExcelFile", lambda *a, **k: pytest.fail("parsed anyway"))
    rows = [["a", "b"]] + [[i, i] for i in range(2000)]
    with pytest.raises(IngestError, match="too large"):
        ingest_files([_xlsx(("S", rows))])


def test_xlsx_cell_count_is_checked_before_parsing(monkeypatch):
    monkeypatch.setattr(ingest, "MAX_CELLS", 100)
    monkeypatch.setattr(ingest.pd, "ExcelFile", lambda *a, **k: pytest.fail("parsed anyway"))
    rows = [["a", "b"]] + [[i, i] for i in range(60)]
    with pytest.raises(IngestError, match="limit is 100 cells"):
        ingest_files([_xlsx(("S", rows))])


@pytest.mark.parametrize("kind", ["csv", "xlsx", "xlsx_gap"])
def test_row_cap_stops_reading_early(kind, monkeypatch):
    rows = [["a", "b"]] + [[i, i] for i in range(5000)]
    file = _xlsx(("S", rows)) if kind == "xlsx" else _csv("\n".join(f"{a},{b}" for a, b in rows))
    if kind == "xlsx":  # refused from the row tags, before openpyxl parses the sheet
        monkeypatch.setattr(ingest.pd, "ExcelFile", lambda *a, **k: pytest.fail("parsed anyway"))
    if kind == "xlsx_gap":  # few row tags, but pandas would read 5000 rows: nrows stops it
        file = _xlsx(("S", rows[:3] + [[None, None]] * 5000 + [[1, 2]]))
    if kind == "csv":  # the reader must stop after the cap, not read all 5000 rows
        real = ingest.csv.reader
        seen = []

        def counting_reader(*a, **k):
            for row in real(*a, **k):
                seen.append(1)
                yield row

        monkeypatch.setattr(ingest.csv, "reader", counting_reader)
    with pytest.raises(IngestError, match="more than 10 rows; the limit is 10"):
        ingest_files([file], max_rows=10)
    if kind == "csv":
        assert len(seen) < 200


def test_cell_budget_spans_all_files(monkeypatch):
    monkeypatch.setattr(ingest, "MAX_CELLS", 100)
    one = "a,b\n" + "1,2\n" * 30  # 62 cells
    assert ingest_files([_csv(one)]).tables
    with pytest.raises(IngestError, match="limit is 100 cells"):
        ingest_files([_csv(one, "x.csv"), _csv(one, "y.csv")])


def test_table_count_checked_before_converting(monkeypatch):
    monkeypatch.setattr(ingest, "coerce_series", lambda s: pytest.fail("converted anyway"))
    files = [_csv("a,b\n1,2\n3,4\n", f"f{i}.csv") for i in range(3)]
    with pytest.raises(IngestError, match="more than 2 tables; the limit is 2"):
        ingest_files(files, max_tables=2)


def test_unclosed_quote_is_an_ingest_error():
    data = 'a,b\n"oops,1\n' + "x,1\n" * 40_000
    with pytest.raises(IngestError, match="Could not parse 't.csv'"):
        ingest_files([_csv(data)])


@pytest.mark.parametrize(
    "file, columns, n",
    [
        (_csv("ACME Corp\nregion,sales\nNorth,10\nSouth,20\nEast,5\n"), ["region", "sales"], 3),
        (_csv("Sales by region,\n,\nregion,sales\nNorth,10\nSouth,20\n"), ["region", "sales"], 2),
        (_csv("Period:,Q1 2024,\n,,\nregion,sales,units\nNorth,10,1\nSouth,20,2\n"), ["region", "sales", "units"], 2),
        (_csv("sep=;\nregion;sales\nNorth;10\nSouth;20\n"), ["region", "sales"], 2),
        (_xlsx(("R", [["ACME Corp"], ["Sales by region, FY2024"], ["Region", "Sales"], ["North", 10], ["South", 20]])), ["region", "sales"], 2),
    ],
)
def test_title_rows_above_narrow_tables(file, columns, n):
    table = ingest_files([file]).tables[0]
    assert list(table.frame.columns) == columns
    assert len(table.frame) == n
    assert table.frame["sales"].tolist()[:2] == [10, 20]


@pytest.mark.parametrize(
    "file",
    [
        _csv("region,2022,2023,2024\nNorth,1,2,3\nSouth,4,5,6\n"),
        _xlsx(("S", [["Region", 2022, 2023, 2024], ["North", 1, 2, 3], ["South", 4, 5, 6]])),
    ],
)
def test_year_headers(file):
    table = ingest_files([file]).tables[0]
    assert list(table.frame.columns) == ["region", "t_2022", "t_2023", "t_2024"]
    assert table.labels["t_2022"] == "2022"
    assert table.frame["t_2024"].tolist() == [3, 6]


def test_date_headers_in_xlsx():
    months = [dt.datetime(2024, 1, 1), dt.datetime(2024, 2, 1)]
    table = ingest_files([_xlsx(("S", [["Region", *months], ["North", 1, 2], ["South", 3, 4]]))]).tables[0]
    assert list(table.labels.values()) == ["Region", "2024-01-01", "2024-02-01"]
    assert len(table.frame) == 2


@pytest.mark.parametrize("text", ["1,2,3\n4,5,6\n7,8,9\n", "2019,2020\n2021,2022\n2023,2024\n"])
def test_numeric_rows_are_not_headers(text):
    with pytest.raises(IngestError, match="No tables"):
        ingest_files([_csv(text)])


@pytest.mark.parametrize(
    "file",
    [
        _csv("name,note\n\u201cBest\u201d plan,\u20ac1250\nOther,\u20ac980\n", encoding="cp1252"),
        _csv("name\tnote\n\u201cBest\u201d plan\t\u20ac1250\nOther\t\u20ac980\n", encoding="utf-16"),
        _csv("name\tnote\n\u201cBest\u201d plan\t\u20ac1250\nOther\t\u20ac980\n", encoding="utf-16-le"),
    ],
)
def test_encodings(file):
    table = ingest_files([file]).tables[0]
    assert table.frame["name"].tolist() == ["\u201cBest\u201d plan", "Other"]
    assert table.frame["note"].tolist() == [1250, 980]


def test_one_bad_byte_in_utf8_file_keeps_the_rest():
    rows = "".join(f"Caf\u00e9 {i},{i}\n" for i in range(200))
    data = ("name,v\n" + rows).encode() + b"bad\xff,3\n"
    table = ingest_files([("m.csv", data)]).tables[0]
    assert table.frame["name"].iloc[0] == "Caf\u00e9 0"
    assert table.frame["name"].iloc[-1] == "bad\ufffd"


@pytest.mark.parametrize(
    "text, expected",
    [
        ("city;sales\nParis;10,50\nRome;20,25\nOslo;3,5\n", [10.5, 20.25, 3.5]),
        ('name;sales\n"A";"1.250,50"\n"B";"2.000,00"\n"C";"\u20ac7,5"\n', [1250.5, 2000.0, 7.5]),
        ("city;sales\nParis;10\nRome;20\nOslo;3\n", [10, 20, 3]),  # plain integers stay
        ("city;sales\nParis;1.5\nRome;2.25\nOslo;3.75\n", [1.5, 2.25, 3.75]),  # no comma: untouched
        ("city;sales\nParis;1,250\nRome;2,500\nOslo;3,000\n", [1250, 2500, 3000]),  # only grouping commas
        ("city,sales\nParis,\"10,50\"\nRome,\"20,25\"\n", ["10,50", "20,25"]),  # not a ';' file
    ],
)
def test_decimal_commas_in_semicolon_files(text, expected):
    table = ingest_files([_csv(text)]).tables[0]
    assert table.frame["sales"].tolist() == expected
    assert table.frame["city" if "city" in table.frame else "name"].notna().all()


@pytest.mark.parametrize(
    "tail, n, dropped",
    [
        ("Total,30\n", 2, 1),
        ("Subtotal,30\nGrand Total,30\n", 2, 2),
        ("TOTALS:,30\n", 2, 1),
        ("East,30\n", 3, 0),
    ],
)
def test_total_rows_are_dropped(tail, n, dropped):
    result = ingest_files([_csv("region,sales\nNorth,10\nTotal Gym,20\n" + tail)])
    frame = result.tables[0].frame
    assert len(frame) == n
    assert frame["region"].iloc[1] == "Total Gym"  # only trailing rows go
    assert [w for w in result.warnings if "total" in w.lower()] == (
        [f"t.csv: dropped {dropped} total row{'s' if dropped > 1 else ''} at the end of the table."] if dropped else []
    )


def test_empty_formula_column_is_reported():
    rows = [["Item", "Qty", "Price", "Total"]] + [[f"I{i}", i, 10, f"=B{i}*C{i}"] for i in range(2, 6)]
    result = ingest_files([_xlsx(("Calc", rows), name="f.xlsx")])
    assert list(result.tables[0].frame.columns) == ["item", "qty", "price"]
    assert result.warnings == [
        "Column 'Total' in f.xlsx › Calc is empty (formulas not calculated?) and was skipped."
    ]


def test_hidden_sheets_are_skipped():
    data = [["k", "v"], ["a", 1], ["b", 2]]
    result = ingest_files([_xlsx(("Data", data), ("lookup", data), ("secret", data), hidden=("lookup", "secret"))])
    assert [t.name for t in result.tables] == ["data"]
    assert result.warnings == [
        "w.xlsx › lookup skipped: hidden sheet.",
        "w.xlsx › secret skipped: hidden sheet.",
    ]


def _zip(entries):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, body in entries.items():
            z.writestr(name, body)
    return buf.getvalue()


@pytest.mark.parametrize(
    "data",
    [
        _xlsx(("S", [["a", "b"], [1, 2]]))[1][:3000],  # truncated
        _zip({"hello.txt": "x"}),  # a zip, but not a workbook
        _zip({"[Content_Types].xml": "<oops", "xl/workbook.xml": "<oops"}),  # broken XML
    ],
)
def test_corrupt_xlsx_is_an_ingest_error(data):
    with pytest.raises(IngestError, match="valid Excel"):
        ingest_files([("bad.xlsx", data)])


def test_memory_error_is_not_hidden(monkeypatch):
    def boom(*a, **k):
        raise MemoryError

    monkeypatch.setattr(ingest.pd, "ExcelFile", boom)
    with pytest.raises(MemoryError):
        ingest_files([retail_workbook()])


def test_blank_check_runs_once_per_cell(monkeypatch):
    calls = []
    real = ingest._is_blank
    monkeypatch.setattr(ingest, "_is_blank", lambda v: calls.append(1) or real(v))
    ingest_files([_csv("a,b,c\n1,2,3\n4,5,6\n,,\n7,8,9\n")])
    assert len(calls) <= 15
