from pathlib import Path

import pytest

from backend.datasets.db import build_database, open_readonly
from backend.datasets.ingest import ingest_files
from backend.datasets.profile import profile_dataset
from backend.tests.fixtures import hr_workbook, retail_workbook, sample_file


class Loaded:
    """An ingested dataset: raw tables, profile and a DuckDB file."""

    def __init__(self, files, tmp: Path):
        self.ingest = ingest_files(files)
        self.frames = {t.name: t.frame for t in self.ingest.tables}
        self.profile = profile_dataset(self.ingest.tables)
        self.db_path = tmp / "data.duckdb"
        build_database(self.db_path, self.ingest.tables)

    def connect(self):
        return open_readonly(self.db_path)


@pytest.fixture
def retail(tmp_path):
    return Loaded([retail_workbook()], tmp_path)


@pytest.fixture
def hr(tmp_path):
    return Loaded([hr_workbook()], tmp_path)


@pytest.fixture
def load(tmp_path):
    """load('hr_employee_data.csv') -> Loaded for a sample file."""
    counter = iter(range(1000))

    def _load(*names):
        sub = tmp_path / f"d{next(counter)}"
        sub.mkdir()
        return Loaded([sample_file(n) for n in names], sub)

    return _load
