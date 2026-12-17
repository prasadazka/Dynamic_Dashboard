"""Detect many-to-one links between tables (e.g. orders.customer_id -> customers.customer_id)."""
from __future__ import annotations

import re
from typing import TYPE_CHECKING

from .models import Link, TableProfile

if TYPE_CHECKING:
    from .ingest import RawTable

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
    best: dict[tuple[str, str, str], tuple[tuple, Link]] = {}
    for y in tables:
        for b in profiles[y.name].columns:
            # Targets are exact keys: never dates, flags or floats, and measures only when the name says key.
            if b.dtype in ("date", "boolean", "number"):
                continue
            key = norm_key(b.name)
            keyish = key.endswith("#")
            if b.role == "measure" and not keyish:
                continue
            values = frames[y.name][b.name].dropna()
            if values.empty or not values.is_unique:  # a duplicated key would fan out joins
                continue
            # A bare 'id' is matched through the table name ('customers.id' <- 'customer_id').
            target = singular(y.name) + "#" if key == "#" else key
            if target == "#":
                continue
            small = b.dtype == "integer" and b.distinct < MIN_NUMERIC_KEY_DISTINCT
            key_values = set(values.tolist())
            for x in tables:
                if x.name == y.name:
                    continue
                for a in profiles[x.name].columns:
                    if _family(a.dtype) != _family(b.dtype) or norm_key(a.name) != target:
                        continue
                    exact = keyish and key == target  # same key name on both sides
                    if small and not exact:
                        continue
                    refs = frames[x.name][a.name].dropna()
                    if refs.empty:
                        continue
                    coverage = float(refs.isin(key_values).mean())
                    if coverage < MIN_COVERAGE:
                        continue
                    link = Link(from_table=x.name, from_column=a.name, to_table=y.name, to_column=b.name, coverage=round(coverage, 3))
                    rank = (exact, coverage)
                    slot = (x.name, a.name, y.name)
                    if slot not in best or rank > best[slot][0]:
                        best[slot] = (rank, link)
    # One link per (from column, to table); best first so query joins pick it.
    ranked = sorted(best.values(), key=lambda rl: (rl[1].from_table, rl[1].to_table, (not rl[0][0]), -rl[0][1], rl[1].from_column, rl[1].to_column))
    return _drop_reverse_duplicates([link for _, link in ranked], profiles)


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
