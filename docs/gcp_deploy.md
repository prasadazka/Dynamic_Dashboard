# Deploying to GCP Cloud Run

Savant AI runs as one Cloud Run service (`savant-ai`) in project `dynamicai-496506`,
region `us-central1`. Every push to `main` builds the image and deploys it
(`.github/workflows/deploy.yml`). There are no API keys: the service account
authenticates to Vertex AI (Gemini) and Cloud Storage.

## One-time setup

```bash
PROJECT=dynamicai-496506
SA=183254474663-compute@developer.gserviceaccount.com   # Cloud Run runtime service account

# Gemini on Vertex AI (enabled 2026-12-16). The runtime service account has roles/editor,
# which already covers Vertex AI and Cloud Storage; the grants below make the need explicit.
gcloud services enable aiplatform.googleapis.com --project $PROJECT
gcloud projects add-iam-policy-binding $PROJECT \
  --member="serviceAccount:$SA" --role="roles/aiplatform.user" --condition=None

# Dataset bucket, deleted after 30 days
gcloud storage buckets create gs://dynamicai-496506-savant-datasets \
  --project $PROJECT --location us-central1 --uniform-bucket-level-access
gcloud storage buckets update gs://dynamicai-496506-savant-datasets \
  --lifecycle-file=docs/bucket-lifecycle.json
gcloud storage buckets add-iam-policy-binding gs://dynamicai-496506-savant-datasets \
  --member="serviceAccount:$SA" --role="roles/storage.objectAdmin"
```

`docs/bucket-lifecycle.json` deletes every object 30 days after it was written, so a
dataset link stops working after 30 days.

## Service settings

`deploy.yml` deploys with 2 GiB of memory, 1 CPU, a 300 s request timeout, at most
5 instances and up to 40 requests at once per instance (Cloud Run's default is 80).
Either is fine: the app limits itself with slots and answers 503 "busy" rather than
running out of memory. `MAX_PENDING_UPLOADS` caps the uploads in progress (a fifth one
gets 503 at once). Of those, `MAX_CONCURRENT_UPLOADS` may be in the memory-heavy phase
(reading, profiling, building the database); the others wait for a slot for up to
`UPLOAD_QUEUE_WAIT_S` seconds, then get 503. Planning with Gemini runs after the heavy
phase, so a second upload is built while the first one waits for Gemini.
`MAX_CONCURRENT_QUERIES` caps DuckDB queries.

Keep `--memory 2Gi`: the memory budget in `backend/config.py` (one upload in its heavy
phase, three more uploads in progress, three queries, the dataset cache in `/tmp`, which
Cloud Run keeps in memory, and Python) adds up to about 2.1 GB of the 2 GiB (2.15 GB)
with the defaults. Raise `MAX_CONCURRENT_UPLOADS`, `MAX_PENDING_UPLOADS`,
`MAX_CONCURRENT_QUERIES` or `CACHE_MAX_MB` only together with the memory.

## Environment variables

Set in `deploy.yml` with `--set-env-vars`:

| Variable | Value on Cloud Run |
|---|---|
| `GCS_BUCKET` | `dynamicai-496506-savant-datasets` (required: on Cloud Run the app refuses to start without it) |
| `GEMINI_MODELS` | `gemini-3.8-flash,gemini-4-argon` |
| `VERTEX_LOCATION` | `global` |
| `GOOGLE_CLOUD_PROJECT` | `dynamicai-496506` |
| `TRUSTED_PROXY_HOPS` | `1` (the `*.run.app` URL; use `2` behind an external HTTPS load balancer) |

The value uses gcloud's `^@^` delimiter syntax because `GEMINI_MODELS` contains a
comma. `--set-env-vars` replaces every plain environment variable of the service, so a
variable set by hand in the console is removed by the next deploy: change settings in
`deploy.yml`. Check names against `backend/config.py`: a misspelled variable is
silently ignored.

`--remove-secrets GROQ_API_KEY` removes the old chatbot's secret-backed variable,
which `--set-env-vars` does not touch. Keep the secret itself in Secret Manager until
the new version has run well for a week: older revisions still reference it, so a
rollback to one of them needs it.

Every variable `backend/config.py` reads, with its default. Anything not in the table
above uses the default on Cloud Run.

| Variable | Default | Meaning |
|---|---|---|
| `GCS_BUCKET` | empty | Bucket for datasets. Empty: datasets are stored under `DATA_DIR` (development only; required on Cloud Run) |
| `DATA_DIR` | `backend/local_data` | Local dataset store when `GCS_BUCKET` is empty |
| `CACHE_DIR` | `<system temp dir>/savant-cache` (`/tmp/savant-cache` on Cloud Run) | Local copies of recently used datasets |
| `CACHE_MAX_MB` | `256` | Cache size cap (also at most 20 datasets). On Cloud Run it counts against memory |
| `AI_ENABLED` | `true` | `false`: no Gemini; rule-based dashboards, chat disabled |
| `GEMINI_MODELS` | `gemini-3.8-flash,gemini-4-argon` | Preferred model first. A model that returns 403 or 404 is skipped for the life of the process |
| `GOOGLE_CLOUD_PROJECT` | unset | Vertex AI project. Unset: the project of the Application Default Credentials |
| `VERTEX_LOCATION` | `global` | Gemini 3.x and 4 models are served from `global` only (`us-central1` returns 404) |
| `GEMINI_THINKING` | `low` | Gemini thinking level for planning, analytics narration and chat: `default` (no thinking config: the model's own default), `minimal`, `low`, `medium` or `high`. A model that rejects the level (400) is called without a thinking config from then on, logged once. See "Thinking level" below |
| `MAX_UPLOAD_MB` | `30` | Upload size limit (Cloud Run's request limit is 32 MB) |
| `MAX_SHEETS` | `30` | Tables (CSV files plus Excel sheets) per upload |
| `MAX_ROWS` | `500000` | Rows per table (CSV file or Excel sheet) |
| `CHAT_PER_IP_LIMIT` | `15` | Chat questions per visitor per hour |
| `CHAT_GLOBAL_LIMIT` | `60` | Chat questions per instance per hour |
| `UPLOAD_PER_IP_LIMIT` | `20` | Uploads per visitor per hour |
| `UPLOAD_GLOBAL_LIMIT` | `200` | Uploads per instance per hour |
| `TRUSTED_PROXY_HOPS` | `1` | Proxies that append to `X-Forwarded-For`; the rate limits use the address they added |
| `MAX_CONCURRENT_UPLOADS` | `1` | Uploads in the memory-heavy phase at once per instance (one near `MAX_UPLOAD_MB` needs ~640 MB); others wait for a slot |
| `MAX_PENDING_UPLOADS` | `4` | Uploads in progress at once per instance (receiving, waiting, building, planning); more get 503 at once |
| `UPLOAD_QUEUE_WAIT_S` | `60` | Seconds an upload waits for a heavy-phase slot before it gets 503 |
| `MAX_CONCURRENT_QUERIES` | `3` | DuckDB queries at once per instance (up to 256 MB each); one that waits over 10 s gets 503 |
| `CORS_ORIGINS` | empty | Comma-separated origins allowed to call the API from another site. Empty: no CORS headers (the SPA is same-origin) |
| `LOG_LEVEL` | `INFO` | Python log level |

The rate limits are kept in memory per instance, so with 5 instances the service-wide
caps are up to 5 times the `*_GLOBAL_LIMIT` values.

Set by the platform, not by you: `K_SERVICE` (Cloud Run sets it; the app then applies
the production checks above and turns off `/docs`) and `PORT` (the container listens
on it; the image defaults to 8080).

## Models

`gemini-3.8-flash` first (much cheaper per question; this is a demo), `gemini-4-argon` as
fallback, location `global` (the newer models return 404 in `us-central1`). On 2026-12-16 the live chat eval scored 38/38 with
`gemini-4-argon` and 37/38 with `gemini-3.8-flash` (one Vertex timeout).
`gemini-4-neon` returned 403: it needs a billing tier this project lacks. To change
models, edit `GEMINI_MODELS` in `deploy.yml` (and the default in `backend/config.py`
and `backend/.env.example`) and re-run the chat eval (see `README.md`).

### Thinking level

`GEMINI_THINKING` (default `low`) sets `ThinkingConfig(thinking_level=...)` on every Gemini
call. Both current models reject `minimal` (400 "Thinking level is unsupported"): it then
behaves as `default`. Measured on 2026-12-17 with the live chat eval (38 questions, 3 at a
time), one upload of `sample_data/retail_sales_data.csv` (planning) and its first
`/analytics` request (narration). Vertex latency varied a lot that day, so the two rounds
were run in opposite orders:

| Level | Round | Eval passed | Avg s per answer | Upload s | Analytics s |
|---|---|---|---|---|---|
| `default` | 1 | 31/38 (seven Vertex 504s/timeouts) | 88.3 | 23.4 | 13.6 |
| `low` | 1 | 38/38 | 31.5 | 30.4 | 21.5 |
| `minimal` (falls back to default) | 1 | 38/38 | 22.4 | 28.4 | 16.8 |
| `medium` | 1 | 38/38 | 20.6 | 24.0 | 14.1 |
| `low` | 2 | 38/38 | **14.6** | 23.1 | 15.5 |
| `default` | 2 | 38/38 | 22.3 | 25.0 | 16.6 |
| `medium` | 2 | 38/38 | 21.6 | 23.4 | 17.5 |
| `low`, `--runs 3` | 3 | 38/38, 38/38, 38/38 | 23.2, 26.6, 39.3 | 23.1 | 13.0 |

Within a round `low` answered chat about a third faster than `default`; planning and
narration times were within the noise. Re-run the eval after changing models or levels.

## Checks after a deploy

```bash
URL=$(gcloud run services describe savant-ai --region us-central1 --format='value(status.url)')
curl -s $URL/api/health     # {"status":"ok","version":"2.0.0","ai":true}
```

Use `/api/health`, not `/healthz`: Cloud Run reserves `/healthz` and answers it with
Google's own 404 page, so the request never reaches the app. (`/healthz` still works locally.)

Then upload a file from `sample_data/` in the browser and ask the chatbot a question.

If the new revision does not start, read its logs
(`gcloud run services logs read savant-ai --region us-central1`). A missing
`GCS_BUCKET` stops startup with "GCS_BUCKET is not set".

## Rollback

```bash
gcloud run revisions list --service savant-ai --region us-central1
gcloud run services update-traffic savant-ai --region us-central1 --to-revisions REVISION=100
```
