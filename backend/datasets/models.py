"""Shared models describing an ingested dataset: column/table profiles and links."""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel

Role = Literal["id", "date", "measure", "dimension", "text"]
Hint = Literal["currency", "percent", "rating"]
DType = Literal["number", "integer", "date", "boolean", "text"]


class ColumnProfile(BaseModel):
    name: str  # SQL-safe identifier used in DuckDB
    label: str  # original header, for display
    dtype: DType
    role: Role
    hint: Optional[Hint] = None
    currency: Optional[str] = None  # ISO code ('USD') when a currency column's values all use one symbol
    null_pct: float = 0.0
    distinct: int = 0
    min: Any = None
    max: Any = None
    mean: Optional[float] = None
    top_values: list[dict] = []
    samples: list[str] = []

    @property
    def is_numeric(self) -> bool:
        return self.dtype in ("number", "integer")


class TableProfile(BaseModel):
    name: str
    label: str
    source: str
    rows: int
    columns: list[ColumnProfile]

    def column(self, name: str) -> Optional[ColumnProfile]:
        return next((c for c in self.columns if c.name == name), None)


class Link(BaseModel):
    """Many-to-one link: from_table.from_column -> to_table.to_column (a key)."""

    from_table: str
    from_column: str
    to_table: str
    to_column: str
    coverage: float


class DatasetProfile(BaseModel):
    tables: list[TableProfile]
    links: list[Link] = []

    def table(self, name: str) -> Optional[TableProfile]:
        return next((t for t in self.tables if t.name == name), None)
