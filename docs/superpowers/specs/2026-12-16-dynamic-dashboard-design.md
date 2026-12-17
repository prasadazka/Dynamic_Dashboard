# Dynamic dashboard and chatbot for uploaded datasets — design

**Date:** 2026-12-16
**Status:** Approved in conversation, pending review of this document
**App:** `savant-ai` (FastAPI backend in `backend/`, React/Vite frontend in `frontend/`)
**Not affected:** the retail demo (`demo-retail/`), which stays a separate Cloud Run service with its own fixed data.

## 1. Goal

A user uploads one or more spreadsheets from any business domain. The app builds a dashboard for that data and a chatbot that answers questions about it, with every number calculated from the uploaded data.

"Any business data" means unknown domains and unknown column names. The 9 files in `sample_data/` (education, finance, aviation, healthcare, HR, logistics, manufacturing, marketing, retail) are the reference cases. A workbook with several related sheets (for example Orders, Customers and Products) must work as one dataset, with questions that span the sheets.

### Decisions

| Topic | Decision |
|---|---|
| Data | Any business data. No retail-specific pages. |
| Several sheets or files | Treated as related tables. Links between them are detected and used for joins. |
| Persistence | Each upload is stored and gets an unguessable shareable link. No login. |
| Size | Up to about 100k rows per table (hard cap 500k), 30 MB per upload. |
| AI model | Gemini on Vertex AI, authenticated by the Cloud Run service account. No API key. |
| Approach | Rule-based profiling, Gemini plans the dashboard as structured queries, DuckDB computes every number, chatbot uses read-only SQL. |

### What this replaces

Today `savant-ai` accepts one CSV, keeps it in server memory (`file_storage` in `backend/api/routes.py`), and builds dashboards from hand-written rules for five domains. Those rules exist twice: in `backend/api/domain_detection.py`, `metrics_generator.py` and `visualization_generator.py`, and in `frontend/src/utils/DataAnalyzer.js`. The chatbot (`backend/api/data_chatbot.py`, `chat_tools.py`) uses Groq with pandas tools on one table.

All of these are removed or replaced. The tool-calling chat design is kept and moved to Gemini and SQL.

## 2. Architecture and data flow

```
Upload (CSV/XLSX, one or more files)
  → Ingest:   each sheet → a DuckDB table
  → Profile:  column roles + links between tables      (rules, no AI)
  → Plan:     Gemini reads the profile → dashboard plan (KPIs + charts as structured queries)
  → Execute:  validate the plan, run it in DuckDB → dashboard at /d/{id}
  → Chat:     Gemini + read-only SQL tool over the same DuckDB
```

### Storage

Cloud Run instances share no memory, so datasets live in a Cloud Storage bucket:

```
gs://dynamicai-496506-savant-datasets/datasets/{id}/
  originals/      the uploaded files, unchanged
  data.duckdb     every table
  meta.json       profile, links, dashboard plan, computed dashboard, title, domain, warnings
```

A dataset never changes after upload. Any instance downloads it to local disk on first use and keeps it in a least-recently-used cache (up to 20 datasets or 1 GB per instance). Dataset IDs are random 128-bit values, URL-safe encoded.

### Backend API

| Endpoint | Purpose |
|---|---|
| `POST /api/datasets` | Upload one or more files. Runs ingest, profile, plan and execute inside the request, then returns `{id}` and the metadata. |
| `GET /api/datasets/{id}` | Metadata: tables, links, title, domain, warnings. 404 if missing or expired. |
| `GET /api/datasets/{id}/dashboard` | The plan with every KPI and chart computed. Takes optional filters; unfiltered results are read from `meta.json`. |
| `POST /api/datasets/{id}/query` | Run one structured query, for drill-downs. |
| `POST /api/datasets/{id}/chat` | Question, history and active filters in; answer, optional chart or table, SQL used and 3 follow-ups out. |

The old endpoints (`/api/upload`, `/api/analyze`, `/api/chat`) are removed.

Processing runs inside the upload request rather than as a background task, because Cloud Run throttles CPU after a response is sent. Expected time is 5–15 seconds at 100k rows. The existing service timeout (300 s) covers it.

### Frontend

- `/upload`: drop one or more files, see processing stages while the request runs ("Reading sheets… Finding links… Building dashboard…"), then go to the dataset.
- `/d/{id}`: dashboard with the chat panel. This is the shareable link.

### AI access

Gemini via Vertex AI, authenticated with Application Default Credentials: the Cloud Run service account in production, the developer's `gcloud` login locally. The model name and region are environment variables (`GEMINI_MODEL`, `VERTEX_LOCATION`). The default is a current Gemini Flash model, for speed and cost.

## 3. Ingestion and profiling

### Reading files

- Accepted: `.csv`, `.xlsx`, `.xlsm`. Several files per upload. `.xls` is rejected with "Please save as .xlsx".
- Limits: 30 MB per upload (Cloud Run's request body limit is 32 MB), at most 30 sheets, at most 500k rows per table.
- Each CSV becomes one table named after the file. Each Excel sheet becomes one table named after the sheet; if two names collide, the file name is prefixed. Names are cleaned into SQL-safe identifiers (`Order Lines` → `order_lines`), and the original names are kept for display.
- Header row: the first of the top 10 rows in which most cells are non-empty text. Rows above it (titles, notes) are ignored.
- Empty sheets, fully empty rows and fully empty columns are dropped. Duplicate column names get a numeric suffix.
- Type conversion: values such as "$1,250.00", "12%" and "1.2k" become numbers; common date formats become dates; yes/no and true/false become booleans. A column is converted only if at least 95% of its non-empty values convert; otherwise it stays text.
- A sheet that can't be read is skipped and recorded as a warning ("Sheet 'Notes' skipped: no table found"). The upload fails only if no table at all could be read.

### Profiling (rules, no AI)

Each column gets:

- **Stats:** type, % blank, distinct count, min/max/mean (numbers), date range (dates), top 10 values (low-cardinality text), 5 sample values.
- **Role**, one of:
  - `id`: at least 98% unique, or a name ending in id, code, no or number together with high uniqueness
  - `date`
  - `measure`: a number meant to be summed or averaged (`salary`, `totalAmount`, `weightKg`)
  - `dimension`: a category to group by (`department`, `store`, `carrier`), including small whole-number codes with few distinct values
  - `text`: long free text (`description`)
- **Hints:** `currency`, `percent` or `rating`, from the name and the values. Hints set formatting and whether a measure is summed or averaged (percent and rating are averaged).

### Links between tables

Column A in table X links to column B in table Y (many-to-one, X → Y) when:

1. B is a key: at least 98% unique, and
2. at least 90% of A's non-empty values are found in B, and
3. their normalised names match (lower-case, underscores and spaces removed, a trailing "id"/"key"/"code" treated alike), or A's name matches Y's table name plus an ID suffix (`customerId` → `customers`).

Types must be compatible. Purely numeric columns with fewer than 20 distinct values are never linked, to avoid accidental overlaps.

Queries join only along these links, from the main table out to lookup tables. This prevents joins from duplicating rows and inflating totals. The dashboard header lists the detected links ("Linked: orders.customerId → customers"). Editing links is not in this version.

## 4. Dashboard plan

### What Gemini produces

Gemini receives the profile: tables, columns, roles, stats, sample values, hints and links. It does not receive the rows. With structured output enforced by a response schema, it returns:

```json
{
  "title": "Employee Overview",
  "domain": "HR",
  "summary": "50 employees across 6 departments, hired 2015–2024.",
  "kpis":   [{ "label": "Avg salary", "query": { }, "format": "currency", "trend": { "column": "employees.hireDate", "grain": "month" } }],
  "charts": [{ "title": "Headcount by department", "type": "bar", "query": { } }],
  "filters": ["employees.department", "employees.hireDate"]
}
```

- 4–8 KPIs, 4–8 charts, up to 4 filters.
- Chart types: `line`, `bar`, `stacked_bar`, `pie`, `table`.
- `format`: `number`, `currency`, `percent`, `duration`; defaults come from column hints.
- `trend` (optional, KPIs only): compares the latest period in the data with the previous one.

### Structured queries

```json
{
  "base": "orders",
  "measures": [{ "agg": "sum", "column": "orders.totalAmount", "as": "revenue" }],
  "group_by": [{ "column": "customers.region" }, { "column": "orders.date", "grain": "month" }],
  "filters":  [{ "column": "orders.status", "op": "=", "value": "paid" }],
  "sort": { "by": "revenue", "dir": "desc" },
  "limit": 12
}
```

- `agg`: `sum`, `avg`, `count`, `count_distinct`, `min`, `max`, or `ratio` (`{ "agg": "ratio", "numerator": {"agg": "sum", "column": "campaigns.revenue"}, "denominator": {"agg": "sum", "column": "campaigns.spend"}, "as": "roi" }`) for rates such as conversion rate, defect rate or ROI.
- `grain` (dates only): `day`, `week`, `month`, `quarter`, `year`.
- Filter `op`: `=`, `!=`, `>`, `>=`, `<`, `<=`, `in`, `between`.
- Columns from other tables are allowed when reachable from `base` through links. The compiler adds the joins.

### Validation

A compiler turns each query into DuckDB SQL with bound parameters. It checks each KPI and chart separately:

- tables and columns exist
- `sum` and `avg` are only applied to numeric columns
- every referenced table is reachable from `base` through links
- the chart type fits the result: `line` needs a date group; `pie` with more than 8 slices becomes the top 7 plus "Other"; `bar` is capped at 12 bars; `table` at 50 rows.

Invalid items are dropped and logged. If fewer than 3 charts remain, or Gemini fails or times out, a rule-based plan fills the gaps:

- **KPIs:** row count of the main table, sums of up to 3 main measures, distinct count of the main ID.
- **Charts:** main measure over time (if there is a date), main measure by the top dimension, row count by the next dimension, top rows as a table.

The main table is the largest table (by rows) among tables that have outgoing links. If no table has outgoing links, it is the largest table.

### Execution

- The unfiltered dashboard is computed once at upload and stored in `meta.json`, so opening a link is instant.
- With filters, the backend re-runs the queries. A filter applies to every query whose `base` can reach the filtered column; others are unchanged and marked as not filtered.

### Frontend

A generic renderer replaces `DataAnalyzer.js` and the per-domain components:

- Header: title, domain, summary, detected links, skipped-sheet warnings.
- Filter bar: dropdown for dimensions (top 100 values), range picker for dates.
- KPI cards and chart cards using Recharts (already a dependency), formatted from `format` and hints.
- Each card has a "How is this calculated?" note generated from the query ("Sum of totalAmount, grouped by customer region").

## 5. Chatbot

### Loop

Gemini with function calling and one tool:

- `run_sql(sql)`: runs one read-only query and returns up to 200 rows plus the total row count. SQL errors are returned to Gemini so it can correct the query.

At most 6 tool calls per question.

The system prompt contains the profile, the links written as join conditions (`orders.customerId = customers.customerId`), the active dashboard filters, and short notes on DuckDB's SQL dialect. History: the last 6 questions with their answers and the SQL used.

### SQL safety

- The DuckDB file is opened read-only, with external access disabled (`enable_external_access = false`), so queries can't read server files or reach the network.
- Before running, the SQL is parsed. Only a single `SELECT` or `WITH … SELECT` statement is accepted. `ATTACH`, `COPY`, `PRAGMA`, `INSTALL`, `LOAD`, `SET` and DDL/DML are rejected.
- 10-second timeout per query; row cap as above.

### Keeping numbers honest

- The final reply is structured: `answer`, optional `chart`, optional `table`, `followups` (exactly 3).
- A chart does not contain numbers from Gemini. It names one `run_sql` result and which columns to use for labels and values, and the backend builds the chart from that result.
- The prompt tells Gemini to rank, compare and subtract inside SQL, not in its own text. (In the retail demo, the model's own comparisons were the main source of wrong answers.)
- If the data can't answer the question, it says so. It applies the active filters unless the user asks otherwise, and states which tables and time range it used.

### Display

Adapted from `frontend/src/components/dashboard/ChatPanel.jsx`:

- the answer, with key figures in bold
- an optional chart, or a small table for list answers
- a collapsed "Show SQL" section with the exact queries
- 3 clickable follow-ups
- an "Analyzing…" indicator while waiting. No streaming in this version.

### Spend limits

Per-visitor and overall hourly question caps, as in the retail demo, set by environment variables (`CHAT_PER_IP_LIMIT`, `CHAT_GLOBAL_LIMIT`).

## 6. Error handling

| Situation | Behaviour |
|---|---|
| File too large, wrong type, empty, unreadable, too many rows | Upload rejected immediately with the specific reason. |
| One sheet unreadable | Sheet skipped, warning shown on the dashboard. |
| Gemini fails while planning | Rule-based plan is used. The dashboard still appears. |
| Gemini fails in chat | One retry, then "Couldn't answer right now, please try again." |
| Gemini rate limit | Friendly "busy, try again in a few seconds" message. |
| Chat question cap reached | Friendly limit message. |
| Unknown or expired dataset | "Dataset not found" page. |

## 7. Privacy and retention

- No endpoint lists datasets. Anyone with a link can view that dataset; this is the accepted trade-off of having no login.
- Datasets are deleted automatically after 30 days by a bucket lifecycle rule (configurable).
- Gemini receives the profile, which includes up to 5 sample values and the top 10 values per column. Other rows stay in DuckDB. Vertex AI runs within the GCP project, and Google does not use Vertex AI customer data for training.

## 8. Testing

### Unit tests (pytest)

- File reading: title rows above the header, notes sheets, blank columns, "$1,250", "12%", mixed date formats, duplicate column names.
- Column roles and hints, on the 9 sample files.
- Link detection: true links in generated workbooks; no link between unrelated small-integer columns.
- Query compiler: joins don't inflate totals; ratio measures; date grains; invalid items are dropped without affecting others.
- SQL guard: rejects `DROP`, multiple statements, `ATTACH`, `COPY`, `PRAGMA`, `INSTALL`/`LOAD`, and `read_csv('/etc/passwd')`.

### Test data

- The 9 files in `sample_data/`.
- Generated workbooks: retail (Orders, Customers, Products), HR (Employees, Departments), and a messy workbook (title rows, a notes sheet, blank columns, currency strings).

### Dashboard checks

For every test dataset: at least 4 KPIs and 4 charts, all valid, and every KPI value equal to the same calculation done separately in pandas.

### Chat eval

A script like `demo-retail/scripts/eval-chat.ts`: about 4 questions per sample dataset, cross-sheet questions on the generated workbooks ("revenue by customer region"), and guardrail cases (off-topic, unknown column, prompt injection, attempts to run non-SELECT SQL). Expected answers are computed in pandas. It must pass completely on 3 consecutive runs before deploying.

### Frontend

The production build passes. Each test dataset is opened in a browser and checked by eye.

## 9. Deployment

One-time setup in GCP project `dynamicai-496506`:

- Create the dataset bucket `dynamicai-496506-savant-datasets` in `us-central1` with uniform access and a 30-day delete rule.
- Enable the Vertex AI API (`aiplatform.googleapis.com`).
- Give the runtime service account `roles/storage.objectAdmin` on the bucket and `roles/aiplatform.user` on the project.

Changes to `.github/workflows/deploy.yml`:

- Add `GCS_BUCKET`, `GEMINI_MODEL` and `VERTEX_LOCATION`; remove `GROQ_MODEL` and the `GROQ_API_KEY` secret.
- Raise memory to 2 GiB.

Work happens on the `dynamic-datasets` branch. A merge to `main` triggers the deploy and replaces the current `savant-ai` app, so the merge happens only after all tests pass and the owner approves.

## 10. Out of scope

Logins, editing links, editing dashboards, streaming chat replies, live database or warehouse connections, `.xls` files.
