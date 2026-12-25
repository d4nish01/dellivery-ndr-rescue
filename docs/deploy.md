# Deploy runbook

Live: https://dellivery-ndr-rescue-eu6y.onrender.com. Web service on Render's free instance, Postgres on Neon. This is what was done, so it can be redone or moved.

## Accounts

- Render: sign in with GitHub, Hobby, no card. The service was created from the public repo URL, not through a GitHub App.
- Neon: sign in with GitHub, free plan, no card. One project, `dellivery-ndr`, branch `production`.
- A TMS key for the deployment: `POST /v1/sandbox/tenants {"name":"dellivery-deploy"}` returns one. A separate key keeps grading data away from eval runs.
- Optional: `GEMINI_API_KEY` for model phrasing. Without it the deterministic engine answers and the console says so.

## Why this shape

The handler is stateless: no sockets, no background loop, and Postgres is reached through Neon's HTTP SQL endpoint rather than a pool. Two things are stateful and both are fine. The rate limiter keeps a token bucket in memory, so under several instances the effective rate can drift above the limit, and the client already handles a 429 with `Retry-After`, so the failure mode is a slower reply rather than a wrong write. The reminder job is a route rather than a timer, so it needs a scheduler; Render's cron jobs are a paid feature, so for the demo the route is called directly.

## Environment variables

| Key | Value |
| --- | --- |
| `DATABASE_URL` | Neon's **direct** host (`ep-...aws.neon.tech`, no `-pooler`). The pooler is what killed a free instance on the earlier deploy |
| `TMS_BASE_URL` | `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | the sandbox key for the deployment |
| `EVAL_HOOKS_ENABLED` | `true` |
| `REMINDER_DELAY_MINUTES` | `45` |
| `MAX_TURNS` | `12` |
| `TMS_RPM` | `25` |
| `PII_SALT` | a random string, set once and kept |
| `NODE_VERSION` | `22.18.0`, because the app runs TypeScript directly and older 22.x does not strip types by default |
| `GEMINI_API_KEY` | optional, for phrasing |
| `GEMINI_MODEL` | `gemini-2.5-flash` |

Do not set `SQLITE_PATH` on the host. It is the local fallback, and without `DATABASE_URL` the app would try to open a SQLite file.

## Service settings

- Runtime: Node. Build command `npm install` (there are no dependencies, so it does nothing). Start command `node src/server.ts`. Free instance, Oregon.
- The server reads `PORT` from the environment, which Render sets.
- Health check path: `/api/health`.

## Steps that were run

1. Neon: create the project, turn connection pooling off, copy the direct connection string.
2. Render: New, Web Service, Public Git Repository, `https://github.com/d4nish01/dellivery-ndr-rescue`, the variables above, deploy.
3. Schema, from a machine with network access: `DATABASE_URL=... node scripts/migrate.ts`.
4. Events: `DATABASE_URL=... TMS_API_KEY=... node scripts/seed-demo.ts 6` pulls 300 NDR events from the sandbox.
5. Smoke the live URL: `node scripts/smoke.ts https://dellivery-ndr-rescue-eu6y.onrender.com <tms_key>`.

## Two Postgres-only problems, both fixed in the code

- Neon's HTTP endpoint runs one statement per request. The schema file has to go statement by statement, so `exec` splits it.
- Its raw-text mode returns numbers as strings, and `"0"` is truthy. That made `handed_off` look true, so every conversation returned an empty reply. The client no longer asks for raw text, and the conversation mapping coerces the counters anyway.

## Reminders

The reminder route is `GET /api/cron/reminders`. On Render's free instance there is no cron, so it is called by hand. Nothing in the conversation flow waits on it: a customer message is answered immediately, and the reminder only covers a customer who has gone quiet.

## Before making it public

Already run on 24 Dec, before the repo went up. Re-run if anything changes:

```bash
grep -rn "$TMS_API_KEY" . --exclude-dir=.git --exclude-dir=.data   # no hits
git log --all -p | grep -c "$TMS_API_KEY"                          # 0
git log --all -p | grep -cE "tms_[0-9a-f]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}"  # 0
git ls-files | grep -E "^\.env$|\.env\.|\.data/|\.sqlite|\.db$"   # only .env.example
git ls-files | grep -iE "dellivery_pack|ndr_events|sample_conversations"  # nothing
git grep -nIE "Kavya|Sneha|Karthik Pillai|Arjun Mehta|Sunita|Ravi Kumar"   # nothing
```

The pilot pack is Dellivery's and stays out of the repository. The eval script reads it from a path passed with `--sample`, and `tests/fixtures/eval-sample.jsonl` is a six-conversation synthetic fixture, so the harness runs without their data.

## After the deploy

- Keep the grading key separate from the one used for eval runs.
- Nothing is submitted on the AccioJob portal by me; that is his to do.
