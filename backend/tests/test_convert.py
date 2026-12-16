import pandas as pd
import pytest

from backend.datasets.convert import coerce_series, parse_number


@pytest.mark.parametrize(
    "text, value, hint",
    [
        ("1,250", 1250.0, None),
        ("$1,250.00", 1250.0, "currency"),
        ("12%", 12.0, "percent"),
        ("1.2k", 1200.0, None),
        ("(300)", -300.0, None),
        ("-$5", -5.0, "currency"),
        ("STU001", None, None),
        ("2024-01-05", None, None),
        ("", None, None),
    ],
)
def test_parse_number(text, value, hint):
    assert parse_number(text) == (value, hint)


def test_currency_strings_become_numbers_with_hint():
    s, hint = coerce_series(pd.Series(["$1,250.00", "$80", "$3.50", None]))
    assert hint == "currency"
    assert s.tolist()[:3] == [1250.0, 80.0, 3.5]
    assert pd.isna(s.iloc[3])


def test_whole_numbers_become_nullable_integers():
    s, _ = coerce_series(pd.Series(["1", "2", "", "4"]))
    assert str(s.dtype) == "Int64"
    assert s.isna().tolist() == [False, False, True, False]


def test_percent_strings():
    s, hint = coerce_series(pd.Series(["12%", "7.5%", "100%"]))
    assert hint == "percent"
    assert s.tolist() == [12.0, 7.5, 100.0]


def test_mixed_date_formats():
    s, _ = coerce_series(pd.Series(["2024-01-05", "05/02/2024", "Mar 3 2024"]))
    assert pd.api.types.is_datetime64_any_dtype(s)
    assert s.dt.strftime("%Y-%m-%d").tolist() == ["2024-01-05", "2024-05-02", "2024-03-03"]


def test_codes_stay_text():
    s, _ = coerce_series(pd.Series(["STU001", "STU002", "STU003"]))
    assert s.tolist() == ["STU001", "STU002", "STU003"]


def test_leading_zero_codes_stay_text():
    s, _ = coerce_series(pd.Series(["00123", "00456", "07890"]))
    assert s.tolist() == ["00123", "00456", "07890"]


def test_booleans():
    s, _ = coerce_series(pd.Series(["Yes", "no", "YES", None]))
    assert s.tolist()[:3] == [True, False, True]


def test_mostly_text_column_is_not_converted():
    values = [str(i) for i in range(18)] + ["n/a-ish", "unknown"]
    s, _ = coerce_series(pd.Series(values))
    assert s.iloc[18] == "n/a-ish"


def test_na_tokens_become_null_and_text_is_stripped():
    s, _ = coerce_series(pd.Series(["  North ", "N/A", "-", "South"]))
    assert s.tolist() == ["North", None, None, "South"]
