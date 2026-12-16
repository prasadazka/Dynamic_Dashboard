import pandas as pd
import pytest

from backend.datasets.convert import coerce_series, currency_code, parse_number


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


# --- review fixes -----------------------------------------------------------


@pytest.mark.parametrize(
    "values, expected",
    [
        (["2024-01-05T10:00:00-05:00", "2024-07-05T10:00:00-04:00"], ["2024-01-05 15:00", "2024-07-05 14:00"]),
        (["2024-01-05T10:00:00Z", "2024-01-06", "2024-01-07T10:00:00+05:30"], ["2024-01-05 10:00", "2024-01-06 00:00", "2024-01-07 04:30"]),
        (["2024-01-05T10:00:00Z", "2024-01-06T10:00:00Z"], ["2024-01-05 10:00", "2024-01-06 10:00"]),
    ],
)
def test_timezones_become_naive_utc(values, expected):
    s, _ = coerce_series(pd.Series(values))
    assert pd.api.types.is_datetime64_any_dtype(s) and s.dt.tz is None
    assert s.dt.strftime("%Y-%m-%d %H:%M").tolist() == expected


@pytest.mark.parametrize(
    "values, expected",
    [
        (["05/02/2024", "13/02/2024", "20/03/2024", "01/04/2024"], ["2024-02-05", "2024-02-13", "2024-03-20", "2024-04-01"]),
        (["05-02-2024", "13-02-2024"], ["2024-02-05", "2024-02-13"]),
        (["05.02.2024", "13.02.2024"], ["2024-02-05", "2024-02-13"]),
        (["01/02/2024", "02/03/2024", "12/13/2024"], ["2024-01-02", "2024-02-03", "2024-12-13"]),
        (["01/02/2024", "02/03/2024"], ["2024-01-02", "2024-02-03"]),
        (["2024-01-05", "13/02/2024", "05/02/2024"], ["2024-01-05", "2024-02-13", "2024-02-05"]),
    ],
)
def test_day_first_dates(values, expected):
    s, _ = coerce_series(pd.Series(values))
    assert s.dt.strftime("%Y-%m-%d").tolist() == expected


@pytest.mark.parametrize("text", ["1.250,50", "1,2,3", "3,5", "12,34", "1,2345", "€1.234,56"])
def test_bad_comma_grouping_does_not_parse(text):
    assert parse_number(text) == (None, None)


@pytest.mark.parametrize("text, value", [("12,34,567", 1234567.0), ("1,234,567.5", 1234567.5), ("-1,000", -1000.0)])
def test_valid_comma_grouping_parses(text, value):
    assert parse_number(text) == (value, None)


def test_comma_decimal_column_stays_text():
    s, _ = coerce_series(pd.Series(["3,5", "2,25", "10,0", "7,75"]))
    assert s.tolist() == ["3,5", "2,25", "10,0", "7,75"]


def test_one_leading_zero_code_keeps_column_text():
    s, _ = coerce_series(pd.Series(["02134"] + ["90210"] * 19))
    assert s.tolist()[:2] == ["02134", "90210"]
    s, _ = coerce_series(pd.Series(["0", "0.5", "0.25", "3"]))
    assert s.tolist() == [0.0, 0.5, 0.25, 3.0]


def test_large_integers_keep_precision():
    s, _ = coerce_series(pd.Series([1234567890123456789, 2]))
    assert str(s.dtype) == "Int64" and s.iloc[0] == 1234567890123456789
    s, _ = coerce_series(pd.Series(["1234567890123456789", "2"]))
    assert s.tolist() == ["1234567890123456789", "2"]


@pytest.mark.parametrize("text, value", [("$(1,250.00)", -1250.0), ("$ (300)", -300.0), ("($300)", -300.0)])
def test_accounting_negatives_with_currency(text, value):
    assert parse_number(text) == (value, "currency")


@pytest.mark.parametrize("token", ["#N/A", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!", "—", "–"])
def test_excel_errors_are_na(token):
    s, _ = coerce_series(pd.Series(["1", "2", token, "4"]))
    assert str(s.dtype) == "Int64"
    assert s.isna().tolist() == [False, False, True, False]


@pytest.mark.parametrize(
    "text, value, hint",
    [
        ("10 m", None, None),
        ("$10m", 10e6, "currency"),
        ("10 M", 10e6, None),
        ("2K", 2e3, None),
        ("1.5bn", 1.5e9, None),
        ("3B", 3e9, None),
        ("4mn", 4e6, None),
    ],
)
def test_magnitude_suffixes(text, value, hint):
    assert parse_number(text) == (value, hint)


@pytest.mark.parametrize("text", ["1e400", "-1e400"])
def test_non_finite_numbers_rejected(text):
    assert parse_number(text) == (None, None)


def test_day_mon_yy_dates():
    s, _ = coerce_series(pd.Series(["5-Jan-24", "06-Feb-24", "17-Mar-24"]))
    assert s.dt.strftime("%Y-%m-%d").tolist() == ["2024-01-05", "2024-02-06", "2024-03-17"]


def test_slow_mixed_date_parsing_only_for_rows_the_inferred_format_misses(monkeypatch):
    calls = []
    real = pd.to_datetime

    def spy(values, **kwargs):
        calls.append((kwargs.get("format"), len(values)))
        return real(values, **kwargs)

    monkeypatch.setattr(pd, "to_datetime", spy)
    s, _ = coerce_series(pd.Series(["Jan 05 2024"] * 200))
    assert s.notna().all() and [f for f, _ in calls] == [None]
    calls.clear()
    s, _ = coerce_series(pd.Series(["Jan 05 2024"] * 180 + ["2024-01-06"] * 20))
    assert s.notna().all() and calls == [(None, 200), ("mixed", 20)]


@pytest.mark.parametrize("values, code", [
    (["$1,250.00", "$80", "-$3.50", None], "USD"),
    (["€12.50", "€8", "(€3)"], "EUR"),
    (["£5", "£7.25", "12"], "GBP"),  # a plain number beside one symbol keeps the code
    (["₹1,00,000", "₹250"], "INR"),
    (["¥1200", "¥80"], "JPY"),
    (["12.50 €", "8 €"], "EUR"),  # symbol after the number
    (["$10", "€5", "$7"], None),  # mixed symbols: no code
])
def test_currency_hint_carries_the_iso_code(values, code):
    _, hint = coerce_series(pd.Series(values))
    assert hint == "currency" and isinstance(hint, str)
    assert currency_code(hint) == code


def test_no_currency_code_without_a_currency_hint():
    assert currency_code(coerce_series(pd.Series(["12%", "7%"]))[1]) is None
    assert currency_code(coerce_series(pd.Series(["1", "2"]))[1]) is None
    assert currency_code("currency") is None  # a bare hint (e.g. from a column name)
    assert currency_code(None) is None
