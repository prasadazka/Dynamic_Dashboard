# Savant AI

Upload CSV or Excel files and get a dashboard and a chatbot for your data. Related sheets
(orders and customers, employees and departments) are linked automatically. Every number in
the dashboard and in chat answers is calculated by DuckDB from the uploaded data; Gemini only
plans the dashboard and writes the SQL.

Design: `docs/superpowers/specs/2026-12-16-dynamic-dashboard-design.md`.

## How it works

1. **Ingest:** each CSV and each Excel sheet becomes a DuckDB table (`backend/datasets/ingest.py`).
2. **Profile:** column roles (id, date, measure, dimension, text), hints (currency, percent,
   rating) and links between tables, by rules (`profile.py`, `links.py`).
3. **Plan:** Gemini reads the profile (not the rows) and returns KPIs and charts as structured
   queries; invalid items are dropped and a rule-based plan fills gaps (`plan.py`).
4. **Execute:** queries are compiled to SQL and run in DuckDB (`query.py`, `execute.py`).
5. **Chat:** Gemini calls a read-only `run_sql` tool until it can answer (`chat.py`, `sql_guard.py`).

Datasets are stored in Cloud Storage (`store.py`) and opened by link: `/d/<id>`. They are
deleted after 30 days. There is no login: anyone with a link can see that dataset.

## Run locally

Requires Python 3.11 and Node 20.

```bash
# Backend (from the repo root)
python -m venv .venv
.venv/Scripts/pip install -r backend/requirements-dev.txt      # macOS/Linux: .venv/bin/pip
cp backend/.env.example backend/.env
gcloud auth application-default login                           # for Gemini; or set AI_ENABLED=false
.venv/Scripts/python -m uvicorn backend.main:create_app --factory --reload --port 8000

# Frontend (another terminal)
cd frontend && npm install && npm run dev                      # http://localhost:5173
```

Try it with the files in `sample_data/` (also downloadable from the upload page).

`create_app` is a factory, so uvicorn needs `--factory`. In development:

- **Storage:** with `GCS_BUCKET` empty (the default) datasets are stored on disk under
  `DATA_DIR` (`backend/local_data`), and no Cloud Storage credentials are needed.
- **AI:** Gemini runs on Vertex AI with Application Default Credentials. Without them
  Gemini is off or its calls fail: dashboards fall back to the rule-based plan and the
  chatbot is unavailable. Set `AI_ENABLED=false` to run without Gemini on purpose;
  `curl -s localhost:8000/api/health` shows `"ai":false` then.
- **Credentials:** either run `gcloud auth application-default login` with an account that
  can use Vertex AI in the project, or point `GOOGLE_APPLICATION_CREDENTIALS` at a
  service-account key, e.g. `GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account-key.json`.
  Keep the key file outside the repository and never commit it. Set
  `GOOGLE_CLOUD_PROJECT` if the credentials' default project is not the one to bill.
- **Settings** are read from the environment and from `backend/.env` (real environment
  variables win). `backend/.env` is gitignored; never commit it.

### Settings

All settings, with their defaults (`backend/config.py`; commented in `backend/.env.example`).
The Cloud Run values are in `docs/gcp_deploy.md`.

| Variable | Default | Meaning |
|---|---|---|
| `GCS_BUCKET` | empty | Bucket for datasets. Empty: store under `DATA_DIR`. Required on Cloud Run |
| `DATA_DIR` | `backend/local_data` | Local dataset store when `GCS_BUCKET` is empty |
| `CACHE_DIR` | `<system temp dir>/savant-cache` | Local copies of recently used datasets |
| `CACHE_MAX_MB` | `256` | Cache size cap (also at most 20 datasets) |
| `AI_ENABLED` | `true` | `false`: rule-based dashboards, chat disabled |
| `GEMINI_MODELS` | `gemini-4-argon,gemini-3.8-flash` | Preferred model first; one that returns 403 or 404 is skipped |
| `GOOGLE_CLOUD_PROJECT` | unset | Vertex AI project. Unset: the credentials' project |
| `VERTEX_LOCATION` | `global` | Gemini 3.x and 4 models are served from `global` only |
| `GEMINI_THINKING` | `low` | Gemini thinking level: `default` (the model's own), `minimal`, `low`, `medium` or `high`. A model that rejects the level is called without one (logged once). Measurements in `docs/gcp_deploy.md` |
| `MAX_UPLOAD_MB` | `30` | Upload size limit |
| `MAX_SHEETS` | `30` | Tables (CSV files plus Excel sheets) per upload |
| `MAX_ROWS` | `500000` | Rows per table |
| `CHAT_PER_IP_LIMIT` | `30` | Chat questions per visitor per hour |
| `CHAT_GLOBAL_LIMIT` | `400` | Chat questions per instance per hour |
| `UPLOAD_PER_IP_LIMIT` | `20` | Uploads per visitor per hour |
| `UPLOAD_GLOBAL_LIMIT` | `200` | Uploads per instance per hour |
| `TRUSTED_PROXY_HOPS` | `1` | Proxies that append to `X-Forwarded-For` (Cloud Run: 1; behind an external load balancer: 2) |
| `MAX_CONCURRENT_UPLOADS` | `1` | Uploads in the memory-heavy phase at once (reading, profiling, building the database); others wait for a slot |
| `MAX_PENDING_UPLOADS` | `4` | Uploads in progress at once (receiving, waiting, building, planning with Gemini); more get 503 "busy" at once |
| `UPLOAD_QUEUE_WAIT_S` | `60` | Seconds an upload waits for a heavy-phase slot before it gets 503 "busy" |
| `MAX_CONCURRENT_QUERIES` | `3` | DuckDB queries at once; one that waits over 10 s gets 503 "busy" |
| `CORS_ORIGINS` | empty | Origins allowed to call the API from another site. Empty: no CORS (Vite proxies `/api` in development) |
| `LOG_LEVEL` | `INFO` | Python log level |

## Tests

```bash
.venv/Scripts/python -m pytest                                  # 500+ unit and API tests, no network
.venv/Scripts/python -m backend.scripts.eval_chat --url http://localhost:8000 --runs 3
```

The chat eval needs a server with Gemini enabled and a high question cap
(`CHAT_PER_IP_LIMIT=1000 CHAT_GLOBAL_LIMIT=5000`).

## Deploy

Every push to `main` deploys to Cloud Run (`.github/workflows/deploy.yml`). See `docs/gcp_deploy.md`.
Check a deployed service with `curl -s $URL/api/health`.
