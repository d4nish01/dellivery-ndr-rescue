# Deploy runbook

The repo is up: https://github.com/d4nish01/dellivery-ndr-rescue. What is left is Vercel with Neon behind it.

## Accounts

- Vercel: sign in with GitHub, Hobby plan, no card.
- Neon: sign in with GitHub, free plan, no card. One Postgres project.
- A TMS key for the deployment: `POST /v1/sandbox/tenants {"name":"dellivery"}` returns one. A fresh key keeps grading data away from my eval runs.
- Optional: `GEMINI_API_KEY` for model phrasing. Without it the deterministic engine answers and the console says so.

## Why a serverless host fits

The request handler is stateless: it opens no sockets, keeps no background loop, and reaches Postgres through Neon's HTTP SQL endpoint rather than a connection pool. Two things are stateful and both are fine here. The rate limiter keeps a token bucket in memory, so under several warm instances the effective rate can drift above the limit; the client already handles a 429 with `Retry-After`, so the failure mode is a slower reply, not a wrong write. The reminder job is a route rather than a timer, so it needs a scheduler, and the Hobby plan's scheduler only runs once a day (see below).

## Environment variables

Set these for Production and Preview:

| Key | Value |
| --- | --- |
| `TMS_BASE_URL` | `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | the sandbox key for the deployment |
| `DATABASE_URL` | the Neon connection string (`postgres://...?sslmode=require`) |
| `EVAL_HOOKS_ENABLED` | `true` |
| `REMINDER_DELAY_MINUTES` | `45` |
| `MAX_TURNS` | `12` |
| `PII_SALT` | a random 32-character string |
| `TMS_RPM` | `25` |
| `GEMINI_API_KEY` | optional, for phrasing |
| `GEMINI_MODEL` | `gemini-2.5-flash` |

Do not set `SQLITE_PATH` on the host. It is the local fallback, and a serverless filesystem is read-only; without `DATABASE_URL` the app would try to open a SQLite file and fail.

## Project settings

- Framework preset: Other. No build command, no output directory, no install step beyond the empty dependency list.
- Root directory: repository root.
- Node.js version: 22.x. `package.json` pins it, and that matters because Vercel's default for a new project is a newer major.
- `vercel.json` sends every path to `api/index.ts`, allows 120 seconds per request (the eval hook can wait out a `Retry-After`), and includes `public/**` in the function bundle so the function can serve the HTML and CSS.

## Steps

1. Neon: create the project, copy the pooled connection string.
2. Vercel: import `d4nish01/dellivery-ndr-rescue`, paste the environment variables, deploy.
3. Apply the schema from a machine with network access: `DATABASE_URL=... node scripts/migrate.ts`.
4. Seed some events: `DATABASE_URL=... TMS_API_KEY=... node scripts/seed-demo.ts 6`.
5. Smoke the live URL: `node scripts/smoke.ts https://<deployment> <tms_api_key>`, which must print 6/6.
6. Open `/`, `/ops.html` and `/chat.html`. The health pill on the landing page should read "eval hooks on · deterministic engine" unless a model key is set.
7. One conversation through the grading hook: `POST /api/eval/conversations` with `{"awb": "<awb>", "tms_api_key": "<key>"}`, then `POST /api/eval/conversations/{id}/messages` with `{"text": "kal dopahar mein aa jao"}`.

## Reminders on the free plan

Vercel's Hobby plan only allows cron jobs that run once a day, and an hourly expression fails the deployment outright. So the reminder route is either a daily cron (`0 3 * * *` pointing at `/api/cron/reminders`) or a manual `GET` during the walkthrough. Nothing in the conversation flow waits on it: a customer message is answered immediately, and the reminder only covers a customer who has gone quiet.

## Before making it public

Already run on 24 Dec, before the repo went up. Re-run them if anything changes:

```bash
grep -rn "$TMS_API_KEY" . --exclude-dir=.git --exclude-dir=.data   # no hits
git log --all -p | grep -c "$TMS_API_KEY"                          # 0
git log --all -p | grep -cE "tms_[0-9a-f]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}"  # 0
git ls-files | grep -E "^\.env$|\.env\.|\.data/|\.sqlite|\.db$"   # only .env.example
git ls-files | grep -iE "dellivery_pack|ndr_events|sample_conversations"  # nothing
git grep -nIE "Kavya|Sneha|Karthik Pillai|Arjun Mehta|Sunita|Ravi Kumar"   # nothing
```

Results at the last check: no sandbox key in any tracked file or in any commit, no secret-shaped strings in history, only `.env.example` tracked and it has empty values, no pilot-pack files, no shipment ids and no customer names from the pack. 61 tracked files.

The pilot pack is Dellivery's and stays out of the repository. The eval script reads it from a path passed with `--sample`, and `tests/fixtures/eval-sample.jsonl` is a six-conversation synthetic fixture with invented brands and a served pincode, so the harness runs without their data. The sandbox key lives only in the deployment's environment variables.

## After the deploy

- Put the live URL in the README where it says it will go.
- Keep the grading key separate from the one used for eval runs.
- Nothing is submitted on the AccioJob portal by me; that is his to do.
