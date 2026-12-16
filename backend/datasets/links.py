"""Detect many-to-one links between tables (e.g. orders.customer_id -> customers.customer_id)."""
from __future__ import annotations

import re
from typing import TYPE_CHECKING

from .models import Link, TableProfile

if TYPE_CHECKING:
    from .ingest import RawTable

KEY_UNIQUENESS = 0.98
MIN_COVERAGE = 0.90
MIN_NUMERIC_KEY_DISTINCT = 20
_KEY_SUFFIXES = ("id", "key", "code", "no", "number")


def norm_key(name: str) -> str:
    """'customer_id', 'CustomerID', 'customerKey' -> 'customer#'. Bare 'id' -> '#'."""
    s = re.sub(r"[^a-z0-9]", "", name.lower())
    for suffix in _KEY_SUFFIXES:
        if s.endswith(suffix):
            return s[: -len(suffix)] + "#"
    return s


def singular(table_name: str) -> str:
    t = re.sub(r"[^a-z0-9]", "", table_name.lower())
    if t.endswith("ies"):
        return t[:-3] + "y"
    if t.endswith("s") and not t.endswith("ss"):
        return t[:-1]
    return t


def _family(dtype: str) -> str:
    return "number" if dtype in ("integer", "number") else dtype


def detect_links(tables: list["RawTable"], profiles: dict[str, TableProfile]) -> list[Link]:
    frames = {t.name: t.frame for t in tables}
    found: list[Link] = []
    for y in tables:
        py = profiles[y.name]
        for b in py.columns:
            if b.dtype in ("date", "boolean"):
                continue
            values = frames[y.name][b.name].dropna()
            if values.empty or values.nunique() / len(values) < KEY_UNIQUENESS:
                continue
            if b.dtype in ("integer", "number") and b.distinct < MIN_NUMERIC_KEY_DISTINCT:
                continue
            targets = {norm_key(b.name), singular(y.name) + "#"} - {"#"}
            key_values = set(values.tolist())
            for x in tables:
                if x.name == y.name:
                    continue
                for a in profiles[x.name].columns:
                    if _family(a.dtype) != _family(b.dtype) or norm_key(a.name) not in targets:
                        continue
                    refs = frames[x.name][a.name].dropna()
                    if refs.empty:
                        continue
                    coverage = float(refs.isin(key_values).mean())
                    if coverage >= MIN_COVERAGE:
                        found.append(Link(from_table=x.name, from_column=a.name, to_table=y.name, to_column=b.name, coverage=round(coverage, 3)))
    return _drop_reverse_duplicates(found, profiles)


def _drop_reverse_duplicates(links: list[Link], profiles: dict[str, TableProfile]) -> list[Link]:
    """For one-to-one pairs keep a single direction: from the bigger table to the smaller one."""
    keep: list[Link] = []
    for link in links:
        reverse = next(
            (r for r in links if r.from_table == link.to_table and r.from_column == link.to_column
             and r.to_table == link.from_table and r.to_column == link.from_column),
            None,
        )
        if reverse is not None:
            mine = (profiles[link.from_table].rows, link.to_table)
            theirs = (profiles[reverse.from_table].rows, reverse.to_table)
            if mine < theirs:
                continue
        keep.append(link)
    return keep
