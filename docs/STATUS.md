# Build status

Last updated 24 Dec 2026, evening IST.

## Where things stand

The code is in this repository, on `main`. 61 files, 67 tests passing, and CI green on every commit since the tree was complete. Deployment is the only step left, and it needs the account sign-ins described in `docs/deploy.md`.

## Done

- Database: `src/db/schema.sql` plus one adapter for SQLite (local and tests) and one for Neon over its HTTP SQL endpoint.
- TMS client: reads and writes, the 429 and 5xx policy, the per-key limiter, the deterministic idempotency key, reconciliation of writes that may have landed, and the expected-state checks in `src/tms/verify.ts`.
- NDR sync with a cursor in `sync_state`, so a restart resumes instead of re-reading the feed.
- The agent: language detection, intents, date and slot parsing, the per-reason playbooks, the promise guard, the optional phrasing layer, the store and the orchestrator with the reminder job.
- Routes: eval hooks, ops API, chat API, metrics, sync and the reminder cron.
- UI: landing page with live metrics, ops console with filters, transcript, write-backs and their keys, the courier timeline and takeover, and a WhatsApp-style customer chat. I checked the screenshots for Tamil, Devanagari and Hinglish rendering before calling it done.
- Tests: 67, covering unit behaviour, the eval-hook contract, an in-memory TMS that loses responses and fails reads, and the adversarial cases.
- Scripts: migrate, seed-demo, smoke, eval and robustness.
- Docs: SOP, discovery note, README, architecture note, walkthrough script, deploy runbook.
- CI: Node 22, the test suite, migrate, then boot the server and curl the health endpoint.

## Sandbox facts the code depends on

- Timeline events: `DELIVERY_FAILED`, `REATTEMPT_SCHEDULED` (detail "date slot: note"), `ADDRESS_UPDATED` (detail "line1, pincode"), `PAYMENT_LINK_SENT` (detail is the link), `RTO_CONFIRMED` (detail is the reason), `CUSTOMER_OPTED_OUT`.
- A write with a new Idempotency-Key and an identical body appends a second timeline entry. The same key replays the first response and adds nothing.
- Address writes return `422 NOT_SERVICEABLE` for pincodes outside the served set, so `GET /v1/pincodes/{pin}` is checked before the write.
- The rate limit hits at about the 21st request in a burst: `429 RATE_LIMITED` with `Retry-After: 35`.
- Random `500 INTERNAL` on reads and writes, roughly one in ten.

## Evaluation

All 300 sample conversations replayed against the live sandbox on 23-24 Dec: 300 of 300 matching gold, 0 constraint violations, 5.6 TMS calls per conversation, p50 1.9 s and p95 35 s. Three conversations failed on a first pass and were fixed and re-run: a Tamil and a Hindi apology that corrected only the pincode, and "Ek accha phone batao" read as delivery talk instead of small talk. Cost with the deterministic engine is Rs 0.00 because it makes no model calls; the cost with phrasing on is not measured, since no model key was available.

## Live

https://dellivery-ndr-rescue-eu6y.onrender.com, on Render's free instance with Postgres on Neon. Health, the ops console and a full conversation through the eval hook all answer on that URL, and the conversation ends with two write-backs (`ADDRESS_UPDATED` then `REATTEMPT_SCHEDULED`) visible on the courier timeline.

Two things bit me on the way there, both Postgres-only: Neon's HTTP endpoint runs one statement per request, so the schema has to go statement by statement, and its raw-text mode hands numbers back as strings, where `"0"` is truthy and closed every conversation before it could reply.

## Left

1. Record the walkthrough using `docs/walkthrough.md`.
2. Optional: add `GEMINI_API_KEY`, re-run the eval with phrasing on, and put both numbers side by side in the README.

## Why the stack is what it is

The first plan was Next.js, Prisma and Vercel. Installs were the risk: the environment I built in wrote tens of thousands of files for a single framework install and the attempts did not finish. So the build has no runtime dependencies at all. Node 22 runs the TypeScript directly, `node:sqlite` covers local storage, Postgres is reached over Neon's HTTP endpoint, and the UI is plain HTML, CSS and JS. No build step, no lockfile drift, cold starts in milliseconds, and every line is something I can explain in the walkthrough. The cost is a hand-written UI instead of React.
