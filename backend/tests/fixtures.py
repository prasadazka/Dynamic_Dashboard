"""Builders for test workbooks. Also used by scripts/eval_chat.py."""
from __future__ import annotations

import datetime as dt
import io
import random
from pathlib import Path

import pandas as pd
from openpyxl import Workbook

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "sample_data"
SAMPLE_FILES = sorted(p.name for p in SAMPLE_DIR.glob("*.csv"))


def sample_file(name: str) -> tuple[str, bytes]:
    return name, (SAMPLE_DIR / name).read_bytes()


def _xlsx(sheets: dict[str, pd.DataFrame]) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        for name, frame in sheets.items():
            frame.to_excel(writer, sheet_name=name, index=False)
    return buf.getvalue()


def retail_frames() -> dict[str, pd.DataFrame]:
    rng = random.Random(7)
    regions = ["North", "South", "East", "West"]
    customers = pd.DataFrame(
        {
            "customerId": [f"C{i:03d}" for i in range(1, 41)],
            "customerName": [f"Customer {i}" for i in range(1, 41)],
            "region": [regions[i % 4] for i in range(40)],
            "segment": [["Consumer", "Business"][i % 2] for i in range(40)],
        }
    )
    categories = ["Electronics", "Clothing", "Home", "Toys", "Garden"]
    products = pd.DataFrame(
        {
            "productId": [f"P{i:03d}" for i in range(1, 26)],
            "productName": [f"Product {i}" for i in range(1, 26)],
            "category": [categories[i % 5] for i in range(25)],
            "unitCost": [round(5 + i * 3.5, 2) for i in range(25)],
        }
    )
    rows = []
    start = dt.date(2024, 1, 1)
    for i in range(1, 301):
        product = products.iloc[rng.randrange(25)]
        qty = rng.randint(1, 5)
        price = round(float(product["unitCost"]) * 1.6, 2)
        rows.append(
            {
                "orderId": f"O{i:04d}",
                "orderDate": start + dt.timedelta(days=rng.randrange(366)),
                "customerId": customers.iloc[rng.randrange(40)]["customerId"],
                "productId": product["productId"],
                "quantity": qty,
                "unitPrice": price,
                "totalAmount": round(qty * price, 2),
                "status": rng.choice(["paid", "paid", "paid", "refunded"]),
            }
        )
    orders = pd.DataFrame(rows)
    orders["orderDate"] = pd.to_datetime(orders["orderDate"])
    return {"Orders": orders, "Customers": customers, "Products": products}


def retail_workbook() -> tuple[str, bytes]:
    return "retail_orders.xlsx", _xlsx(retail_frames())


def hr_frames() -> dict[str, pd.DataFrame]:
    rng = random.Random(11)
    departments = pd.DataFrame(
        {
            "departmentCode": [f"D{i:02d}" for i in range(1, 7)],
            "departmentName": ["Engineering", "Sales", "Marketing", "Finance", "Support", "HR"],
            "location": ["Berlin", "London", "London", "Paris", "Lisbon", "Berlin"],
            "budget": [900000, 600000, 400000, 350000, 300000, 200000],
        }
    )
    employees = pd.DataFrame(
        {
            "employeeId": [f"E{i:03d}" for i in range(1, 61)],
            "employeeName": [f"Employee {i}" for i in range(1, 61)],
            "departmentCode": [f"D{rng.randint(1, 6):02d}" for _ in range(60)],
            "hireDate": pd.to_datetime([dt.date(2015, 1, 1) + dt.timedelta(days=rng.randrange(3600)) for _ in range(60)]),
            "salary": [rng.randrange(40000, 140000, 1000) for _ in range(60)],
            "performance": [round(rng.uniform(2.5, 5.0), 1) for _ in range(60)],
        }
    )
    return {"Employees": employees, "Departments": departments}


def hr_workbook() -> tuple[str, bytes]:
    return "hr.xlsx", _xlsx(hr_frames())


def messy_workbook() -> tuple[str, bytes]:
    """Title rows above the header, a blank row, an empty column, currency/percent strings, a notes sheet."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Report"
    ws.append(["Quarterly Sales Report"])
    ws.append([])
    ws.append(["Region", "Sales", "Margin", "Date", None])
    ws.append(["North", "$1,250.00", "12%", "2024-01-05", None])
    ws.append(["South", "$980.50", "9.5%", "05/02/2024", None])
    ws.append([])
    ws.append(["East", "$2,100.00", "15%", "2024-03-03", None])
    ws.append(["West", "$640.25", "7%", "2024-04-11", None])
    notes = wb.create_sheet("Notes")
    notes.append(["Prepared by finance"])
    notes.append(["Do not distribute"])
    buf = io.BytesIO()
    wb.save(buf)
    return "messy.xlsx", buf.getvalue()
