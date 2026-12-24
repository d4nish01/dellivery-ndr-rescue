# Deploy runbook (for the morning session)

Everything below needs the account owner present. None of it has been done yet.

## What we need from him

1. **GitHub** - a session on his `d4nish01` account (or a token with `repo` scope) to create the repository and push.
2. **Vercel** - sign-in with GitHub, free Hobby plan, no card.
3. **Neon** - sign-in with GitHub, free plan, one Postgres project.
4. **A TMS key** - `POST /v1/sandbox/tenants {"name":"dellivery"}` returns `api_key`. A fresh one for the deployment keeps grading data separate from eval runs.
5. **`GEMINI_API_KEY`** - optional. Without it the deterministic engine answers; with it the agent also gets model-assisted phrasing. His vault has a "Gemini API key" entry; he pastes it into Vercel himself or approves a vault fill on the Vercel env page.

## Repository

- Name: `dellivery-ndr-rescue`
- Description: "AI agent that rescues failed cash-on-delivery deliveries over a WhatsApp-style chat, with idempotent TMS write-back and an ops console."
- Visibility: public (the brief requires it, created after the brief unlocked).
- Default branch `main`, one clean initial commit, no secrets in history.

## Vercel project

- Framework preset: **Other**. No build command, no output directory.
- Root directory: repository root. `vercel.json` routes everything to `api/index.ts`.
- Environment variables (Production and Preview):

| Key | Value |
| --- | --- |
| `TMS_BASE_URL` | `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | the sandbox key for the deployment |
| `DATABASE_URL` | the Neon connection string (`postgres://...?sslmode=require`) |
| `EVAL_HOOKS_ENABLED` | `true` |
| `REMINDER_DELAY_MINUTES` | `45` |
| `MAX_TURNS` | `12` |
| `PII_SALT` | a random 32-character string |
| `GEMINI_API_KEY` | his key, if he wants model phrasing |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `TMS_RPM` | `25` |

## Before the repo goes public (checked 23 Dec, re-run before pushing)

Run these from the repository root and paste the output into the deploy log:

```bash
grep -rn "$TMS_API_KEY" . --exclude-dir=.git --exclude-dir=.data   # no hits
git log --all -p | grep -c "$TMS_API_KEY"                          # 0
git log --all -p | grep -cE "tms_[0-9a-f]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}"  # 0
git ls-files | grep -E "^\.env$|\.env\.|\.data/|\.sqlite|\.db$"   # only .env.example
git ls-files | grep -iE "dellivery_pack|ndr_events|sample_conversations"  # nothing
git grep -nIE "Kavya|Sneha|Karthik Pillai|Arjun Mehta|Sunita|Ravi Kumar"   # nothing
```

Results at the last check: no sandbox key in any tracked file or in any commit; no secret-shaped strings in history; only `.env.example` tracked, with empty values; no pilot-pack files, no shipment ids, no customer names from the pack; 60 tracked files, 272 KB of history.

The pilot pack is Dellivery's. It stays out of the repository: the eval script reads it from a path passed with `--sample`, and `tests/fixtures/eval-sample.jsonl` is a six-conversation synthetic fixture with invented brands and a served pincode, so the harness can run without their data. The sandbox key lives only in the deployment's environment variables.

## Steps

1. `git init`, commit, create the public repo, push `main`.
2. Create the Neon project, copy the pooled connection string.
3. Import the repo in Vercel, set the environment variables, deploy.
4. Apply the schema: `DATABASE_URL=... node scripts/migrate.ts`.
5. Warm the cache: `TMS_API_KEY=... node scripts/seed-demo.ts 6` (about 300 events).
6. Smoke test the live URL: `node scripts/smoke.ts https://<deployment> <tms_api_key>` - it must print 6/6 checks passed.
7. Open `/`, `/ops.html` and `/chat.html` on the live link and screenshot each.
8. Optional: a Vercel cron for reminders, `0 * * * *` on `/api/cron/reminders`.

## After the deploy

- Update the README with the live URL and the eval numbers.
- Keep the grading sandbox key separate from the one used for eval runs.
- Nothing is submitted on the AccioJob portal by us; that is his to do.
