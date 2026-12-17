# Analytics tab: design

**Goal.** Add a third tab, Analytics, next to Upload and Dashboard. It shows more insights, trends and analytics for the user's own data: plain-English findings backed by numbers computed from the data, trends over time, what drove a change, breakdowns and gaps between groups, relationships between measures, unusual values, a chart builder for exploring, and a profile of the data.

**Approved by the owner on 2026-12-17.** The sections are:
1. key insights;
2. trends;
3. what's driving the change;
4. comparisons and relationships;
5. explore;
6. data profile.

They use the same filters as the dashboard. The full-data result is computed on first open and then saved. Without AI, the insights use template sentences.

## Principles

- **Numbers come from DuckDB, never from the model.** Gemini only rewrites the computed facts as sentences. Every number in an AI sentence must appear in the facts it cites; otherwise that sentence is dropped.
- **Reuse the existing engine:**
  - `query.compile_query` / `Filter` / `Query`;
  - `db.run_query` (query slots, timeouts);
  - `execute` helpers (`_scale`, the complete-period logic used for KPI trends);
  - the `plan` helpers (`main_table`, `_grain_for`, `_dimension_rank` / well-sized dimensions, `infer_format`, `_pretty` / `human_label`);
  - `llm.generate_json`.
- **Each analysis is isolated.** A failing analysis (QueryError, QueryTimeout, duckdb.Error) is skipped and logged. `QueryBusy` propagates, and the API returns 503.
- **Bounded cost.**
  - At most about 40 queries per analytics run, and about 5 s on a 100k-row table.
  - A time budget (`BUDGET_S`, 8 s), checked before each analysis and each dimension: analyses not started by then are skipped. If it runs out before any analysis is done, `QueryTimeout` (HTTP 504). There is no cross-thread cancellation.
  - One Gemini call per dataset, only for the unfiltered result, which is then saved.
  - Filtered results use rule-based wording and an in-memory cache.

## Backend

### `backend/datasets/insights.py` (new)

`compute_analytics(con, profile, plan, filters) -> dict` returns the response body below, without `narrative`/`generated_at`/cache fields. The caller adds those.

**Choosing what to analyse**
- **Base table:** `plan.main_table(profile)`.
- **Date column:** the base table's main date column, i.e. the one the KPI trends use when the plan has one; otherwise the first `date`-role column. It may be `None`.
- **Key measures (up to 4):** additive measures (`sum` of `measure`-role columns that aren't ratings/percent, plus `count` of rows) and average-type measures (rating or percent hints → `avg`). Prefer the measures the dashboard KPIs use, then other measure columns of the base table in profile order.
- **Dimensions (up to 5):** well-sized dimensions reachable from the base table, using the fallback planner's ranking (3–12 distinct values first; mostly-empty and free-text columns last). A column with more distinct values than 80% of the analysed rows (the row count under the filters) is left out.
- **Entity dates:** a date that says when an entity began (its name or label contains enrol, enroll, hire, admission, admit, signup, sign_up, join, start, birth, dob or registration), or a date on almost every row with few rows per period, describes cohorts: only the row count is trended by it.
- **Sparse measure columns:** zero or empty on at least 50% of the analysed rows (a credit column that is 0 except on credit transactions). They get no gaps and no correlations: those would be obvious ("higher for credit") or mechanical (credit vs debit).

**Analyses**

| Analysis | What it computes |
|---|---|
| Trends | For each key measure, if there is a date column: the series at the grain from `_grain_for` (at most 120 most recent points), with every period between the first and the last. A period without rows is 0 for sums and counts when the dates are evenly spaced and recorded at least once per period (no rows means none happened); otherwise it is null (unknown), and sums are not trended at all (totals of non-adjacent periods are no series). A 3-period moving average (`avg`) over 3 consecutive periods with values, else null, and `partial_last` when the last period is incomplete (the same rule as the KPI trends). `change` compares the last two complete periods, only when they are adjacent. `overall` compares the first and last complete periods. `best`/`worst` are taken over complete periods with at least 5 rows. `seasonality`: by weekday when the grain is day or week and there are at least 8 weeks of data; by month of year when there are at least 2 years of data. Report it only when the peak bucket's lift over the bucket mean is at least 15%. |
| Drivers | For additive key measures with a trend `change`, per dimension: each value's measure in the from and to periods, the change, and its share of the total change. Keep the top 8 values by absolute change. Keep a dimension only if its top value explains at least 25% of the change. |
| Breakdowns | For additive key measures × dimensions: the top 10 values with their share, the share of the top 1 and top 3 (`top_share`), and how many values make up 80% (`pareto_n`). |
| Gaps | For average-type measures (and `avg` of additive measure columns; one per column, named as its avg KPI if there is one) × dimensions, except sparse columns: the overall average, plus the highest and lowest group with n ≥ 5 rows and a non-zero average, each with its `diff_pct` from the overall average. Keep only when \|diff\| ≥ 10%. |
| Correlations | Pearson `corr()` between numeric measure columns of the base table that aren't sparse, at most 6 columns (15 pairs). Keep \|r\| ≥ 0.5 with n ≥ 20, sorted by \|r\|. |
| Outliers | Per measure column of the base table (each column once): rows above Q3 + 3×IQR (`quantile_cont`), with count, threshold, max and median. Keep only when 0 < count ≤ 5% of rows. |

**Facts → insights**
- Every kept result becomes one or more facts, each with an id, a `kind`, a `score` and a rule-based `headline` + `detail` with formatted numbers.
- **Formatting:**
  - thousands separators;
  - currency symbol for USD ($), EUR (€), GBP (£), INR (₹), JPY (¥); otherwise the ISO code followed by a space;
  - percents with at most 1 decimal;
  - large values shortened only in headlines (1.2M, 34.5k).
- Choose up to 8 insights, at most 2 per kind, highest score first.
- **Score by kind:** trend → |pct|; driver → share × |pct|; concentration → top-3 share; gap → |diff_pct|; correlation → |r|; outlier → max ÷ threshold, capped.

### Narrative: `narrate(llm, facts, context) -> list[insight] | None` (in `insights.py`)

- One `llm.generate_json` call. Its input:
  - the dataset title and domain;
  - the facts as JSON lines of id, kind, headline and detail, with the numbers already formatted. Values and labels from the data are cut to 80 characters, and the system prompt says the facts are data, not instructions.
- It asks for 5–8 insights as `{fact_ids, headline (≤ 90 chars), detail (≤ 240 chars), sentiment}`, written for a business reader. It must use only numbers present in the cited facts, give no advice beyond what the data shows, and not treat correlation as cause.
- **Validation (`_check_insight`).** Each fact carries a direction (+1 up or higher, -1 down or lower, 0 none), its dimension values with their own direction, and its labels. An insight is dropped unless, in its headline and detail:
  - `fact_ids` exist;
  - every number matches a number of the cited facts of the same class (percent, points, currency with its symbol, plain) and value; a negative number needs a negative one; a k/M/B number only matches a fact value that rounds to it (within 5%);
  - every date (quarter with or without a year, month name or abbreviation with an optional day and year, weekday, year) appears in the cited facts;
  - every rise/fall word (rose, increased, up, grew, higher, gained, fell, decreased, down, dropped, declined, lower, lost...) agrees with the cited facts: next to a dimension value, that value's direction decides ("lower than X" flips it); a correlation's words must match its sign; multiples (doubled, halved, twice, 3x) are not allowed;
  - there is no advice or cause (should, must, recommend, need to, ought, consider, because, caused by, due to);
  - there is something to check: a number or date, a dimension value of the cited facts, or both labels of a cited correlation.
  - Words inside the data's own values and labels (a "Fall 2025" semester) are not read as directions or advice.
- **Sentiment:** a cited trend or driver fact with a positive or negative sentiment (direction × polarity) gives the insight its sentiment; otherwise the AI's.
  - Insights that fail are dropped. If fewer than 3 remain, or on `LLMError`/timeout, return `None`, and the caller uses the rule-based insights.
- The result's `section` and `kind` come from the first cited fact.

### Storage and service

- **`DatasetStore`**: add `read_json(dataset_id, name)` and `write_json(dataset_id, name, obj)`.
  - Only names of the form `analytics-v{N}-ai.json` and `analytics-v{N}-rules.json` (N a positive integer, no leading zero) are allowed.
  - They use the backend's `upload_bytes` / `download` under the dataset's key prefix (with `if_generation_match=0` semantics: a 412 counts as success) and the local cache directory.
  - `read_json` returns `None` when the file is missing.
- **`DatasetService.analytics(dataset_id, filters)`:**
  - **No filters:** the narrative mode is `ai` when an `llm` is configured, else `rules`. Return the saved `analytics-v{ANALYTICS_VERSION}-{mode}.json` (currently v3) when its `version` and `narrative` match. Otherwise compute it, narrate it (if `llm`), save it under that name and return it. With an LLM only `-ai` is read and written: when the AI fails, the rule-based result is not saved but kept in memory for 10 minutes, then the AI is asked again. Without one only `-rules`. So a result saved while the AI was off is never served once it is on. Saved files are create-only on Cloud Storage, so each version has its own file: bumping `ANALYTICS_VERSION` recomputes, and other versions' files are never read.
  - The in-memory LRU is checked before any storage read, and keeps unfiltered results too.
  - **With filters:** compute with rule-based insights. Cache in an in-process LRU (64 entries, keyed by the dataset id and the canonical filter JSON).
- **`DatasetService.preview(dataset_id, table, limit=50)`:** the first `limit` rows (at most 100) of one table, through `run_query`, as `{columns, rows}`, text cells cut to 200 characters. The table must exist in the profile.
- **`DatasetService.get`:**
  - `tables[].columns[]` gains `null_pct`, `distinct`, `min`, `max`, `currency`, `top_values` (at most 5).
  - It gains an `explore` object: `{base, measures: [{ref, label, aggs, format, currency}], groups: [{ref, label, kind: "dimension"|"date", grains?}]}`, covering the base table and the tables reachable from it. `aggs` is a subset of `sum`, `avg`, `min`, `max`, `count_distinct`. Count of rows is always offered as `{ref: null, label: "Rows", aggs: ["count"]}`.

### API (`backend/api/datasets.py`)

- `GET /api/datasets/{id}/analytics?filters=<json>`: filters parse exactly as for `/dashboard`. Errors:
  - 404 for an unknown dataset;
  - 400 for invalid filters;
  - 400 for a QueryError;
  - 503 for QueryBusy (existing handler);
  - 504 for a timeout of the whole request.
- `GET /api/datasets/{id}/preview?table=<name>&limit=<1..100>`: 404 for an unknown dataset or table, 400 for a QueryError, 504 for a QueryTimeout.

### Response: `GET /analytics`

```json
{
  "version": 3,
  "generated_at": "2026-12-17T05:00:00+00:00",
  "narrative": "ai",
  "filtered": false,
  "applied_filters": [],
  "skipped_filters": [],
  "base": {"table": "orders", "label": "Orders", "rows": 1000},
  "date_column": {"ref": "orders.order_date", "label": "Order date", "min": "2024-01-02", "max": "2024-12-30"},
  "insights": [
    {"id": "i1", "kind": "trend", "section": "trends", "sentiment": "negative",
     "headline": "Revenue fell 18% in Nov 2024",
     "detail": "Revenue went from $120,400 in Oct 2024 to $98,700 in Nov 2024. North accounts for 70% of the drop."}
  ],
  "trends": [
    {"measure": {"label": "Revenue", "agg": "sum", "format": "currency", "currency": "USD", "polarity": 1},
     "description": "Total revenue by month of order date",
     "grain": "month",
     "points": [{"period": "2024-01-01", "value": 1234.5, "avg": null}],
     "partial_last": false,
     "change": {"from_period": "2024-10-01", "to_period": "2024-11-01", "from": 120400, "to": 98700, "pct": -0.18},
     "overall": {"from_period": "2024-01-01", "to_period": "2024-11-01", "from": 90000, "to": 98700, "pct": 0.097},
     "best": {"period": "2024-07-01", "value": 140000},
     "worst": {"period": "2024-02-01", "value": 80000},
     "seasonality": {"by": "weekday", "peak": "Monday", "lift_pct": 0.23, "values": [{"bucket": "Mon", "value": 5000}]}}
  ],
  "drivers": [
    {"measure": {"label": "Revenue", "agg": "sum", "format": "currency", "currency": "USD"},
     "dimension": {"ref": "customers.region", "label": "Region"},
     "grain": "month", "from_period": "2024-10-01", "to_period": "2024-11-01", "total_change": -21700,
     "items": [{"value": "North", "from": 50000, "to": 34800, "change": -15200, "share": 0.70}]}
  ],
  "breakdowns": [
    {"measure": {"label": "Revenue", "agg": "sum", "format": "currency", "currency": "USD"},
     "dimension": {"ref": "products.category", "label": "Category"},
     "values_total": 12, "top_share": {"top1": 0.31, "top3": 0.62}, "pareto_n": 5,
     "items": [{"value": "Electronics", "amount": 310000, "share": 0.31}]}
  ],
  "gaps": [
    {"measure": {"label": "Salary", "agg": "avg", "format": "currency", "currency": "USD", "polarity": 1, "ref": "employees.salary"},
     "dimension": {"ref": "employees.department", "label": "Department"},
     "overall": 91360,
     "high": {"value": "Engineering", "avg": 104071.43, "n": 14, "diff_pct": 0.139},
     "low": {"value": "Support", "avg": 70000, "n": 6, "diff_pct": -0.234}}
  ],
  "correlations": [
    {"a": {"ref": "orders.discount", "label": "Discount"}, "b": {"ref": "orders.quantity", "label": "Quantity"}, "r": 0.82, "n": 980}
  ],
  "outliers": [
    {"column": {"ref": "orders.total_amount", "label": "Total amount", "format": "currency", "currency": "USD"},
     "count": 3, "threshold": 5000, "max": 12000, "median": 800}
  ]
}
```

- Field types:
  - `measure.polarity` (on trends, drivers, breakdowns and gaps): 1 when higher is better, -1 when lower is better (costs, defects), 0 when neither;
  - `gaps[].measure.ref` is the measure column;
  - percents (`pct`, `share`, `diff_pct`, `lift_pct`, `top1`, `top3`) are fractions;
  - periods are ISO dates (the period start);
  - `format` is `currency`, `percent` or `number`.
- Percent-hinted measure values are already scaled to 0–100, as on the dashboard.
- Empty sections are empty lists. `date_column` is null when there is no date.
- `narrative` is `"ai"` or `"rules"`.

## Frontend

- **Route:** `/d/:id/analytics` → `AnalyticsPage`, a fresh page per id like `DatasetPage`.
- **Navigation:**
  - The sidebar gets three items: Upload, Dashboard, Analytics (`FiBarChart2`).
  - The Dashboard and Analytics links keep the current `?f=` filters.
  - Both dataset pages also show a small Dashboard | Analytics tab switch under the header.
- **Shared with the dashboard:**
  - `DashboardHeader`;
  - `FilterBar` (filters in `?f=`, same format and options; the options come from `GET /dashboard`);
  - the chat panel.
  - Move the shared loading and filter-state logic into a hook, so the two pages don't duplicate it.
- **Sections, in order (an empty section is hidden, with a short note when that is useful, e.g. "No date column, so there are no trends"):**
  1. **Key insights:** cards with an icon per kind, the headline and the detail, coloured by sentiment.
     - The badge says "AI summary of computed facts" or "Automatic insights".
     - When filtered, a note says insights for filtered data use automatic wording.
  2. **Trends:** one card per measure:
     - a line chart with the moving average dashed;
     - chips for change vs the previous period, change over the whole range, best and worst period;
     - a seasonality mini-bar when present;
     - a "last period incomplete" note when `partial_last`.
  3. **What's driving the change:** a horizontal diverging bar chart per driver block, green up and red down, titled e.g. "Revenue change Oct → Nov 2024 by Region".
  4. **Breakdown and comparisons:**
     - a concentration bar or list ("Top 3 = 62%", "5 of 12 make up 80%");
     - gap cards (high and low vs average);
     - correlations (a pair, an r bar, plain words such as "strongly rise together", and a note that correlation is not causation);
     - outliers.
  5. **Explore:**
     - selects for measure and aggregation, group by (with grain for dates), chart type (bar, line, pie, table) and top N (10/20/50);
     - it runs `POST /query` with the current filters and renders with the existing `ChartCard`.
  6. **Data profile:**
     - per table: row count, plus a column table with label, type, role, empty %, distinct, min–max or top values;
     - a "Preview rows" toggle that loads `GET /preview`.
- **Formatting:** use `utils/format` (currency codes, percent, grain-aware dates) and the existing chart components and palette, so the page looks like the dashboard.

## Testing

- **Backend unit tests (fixtures with known answers):**
  - trend change and partial last period;
  - seasonality detection;
  - drivers' shares adding up;
  - Pareto/top share;
  - gaps with min n;
  - correlation thresholds;
  - IQR outliers;
  - each analysis skipped when its inputs are missing;
  - QueryBusy propagates;
  - narrative validation (an invented number is dropped; fewer than 3 kept → `None`);
  - the store JSON round trip;
  - service caching (saved once, LLM called once);
  - the API 404/400 cases and the preview endpoint.
- **Every sample in `sample_data/`:** analytics computes without errors in under 5 s, with at least 3 insights.
- **Frontend:** `npm run build`, plus a browser check of all sections on a few samples, filtered and unfiltered.
