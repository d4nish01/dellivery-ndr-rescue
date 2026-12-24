# Architecture

```
                    ┌──────────────────────────────┐
   TMS sandbox ───► │ poller (src/tms/sync.ts)     │──► ndr_events (cache)
   (flaky, 30 rpm)  │ client (retry, 429, limits)  │
                    └──────────────┬───────────────┘
                                   │
   webhook ────────────────────────┤
                                   ▼
                    ┌──────────────────────────────┐
   customer chat ◄──│ orchestrator (playbooks)     │──► tms_actions (audit)
   (web UI/API)     │ nlu · language · guard       │        │
                    │ llm (optional phrasing)      │        ▼
                    └──────────────┬───────────────┘  performAction: idempotency
                                   │                  key + reconciliation
                                   ▼
                    ┌──────────────────────────────┐
   ops console ◄────│ routes (eval, ops, chat)     │
                    └──────────────────────────────┘
```

One framework-free request handler (`src/app.ts`) sits behind two adapters: `src/server.ts` for `node:http` locally and `api/index.ts` for Vercel. Storage is behind one `Db` interface with two drivers: `node:sqlite` locally and in tests, Postgres on Neon over its HTTP SQL endpoint in production.

## Request lifecycle

1. **Ingest.** `POST /api/sync` (or a cron) pulls 50 events per page, upserts them into `ndr_events` and stores the page cursor in `sync_state`. A webhook hit starts a conversation directly.
2. **Open.** `POST /api/eval/conversations` or `/api/conversations` reads the shipment and the NDR, picks the opening move from the reason code, picks the language from `preferred_language`, and writes the greeting.
3. **Turn.** `POST /api/eval/conversations/{id}/messages` parses the message (`src/agent/nlu.ts`), routes it through the playbook (`src/agent/orchestrator.ts`), executes any TMS write *before* replying, and persists the transcript.
4. **Write.** `performAction` derives the idempotency key, short-circuits a replay, sends the write, and reconciles on an uncertain failure.
5. **Observe.** The ops console reads conversations, write-backs and the live shipment timeline; takeover flips the conversation to `handed_off`, and the orchestrator then answers with nothing.

## Data model

| Table | Holds |
| --- | --- |
| `ndr_events` | Cached NDR events, keyed by AWB (name, phone and address kept for the conversation, never logged) |
| `conversations` | AWB, reason, language, status, outcome, playbook state (JSON), per-conversation TMS key, reminder and hand-off flags |
| `messages` | Transcript with role (`customer`, `agent`, `ops`, `system`) |
| `tms_actions` | One row per write decision: action, idempotency key (unique), status, HTTP status, attempts, error |
| `sync_state` | Poll cursor |

SQL is a portable subset (text timestamps, integer booleans, JSON as text) so the same statements run on SQLite and Postgres; the Postgres adapter translates `?` placeholders to `$n`.

## The write path in detail

```
decision ──► key = sha256(awb|action|canonical(decision))
              │
              ├─ row exists and landed ──► return "replayed" (no HTTP)
              │
              ├─ POST with Idempotency-Key
              │     ├─ 2xx ─────────────► "succeeded"
              │     ├─ 4xx ─────────────► "failed" (nothing landed, no retry)
              │     └─ 5xx / timeout ───► read the shipment back
              │                              ├─ expected state present ──► "reconciled"
              │                              └─ absent ──► resend same key ──► "succeeded"/"failed"
```

Expected states: `next_attempt` matches date and slot, address line and pincode, `PREPAID_PENDING`, `RTO_CONFIRMED`, `opted_out`.

## Agent design

- **Language** (`language.ts`): script detection (Devanagari, Tamil) plus Roman-Hinglish markers; the NDR's registered language sets the opening.
- **NLU** (`nlu.ts`): deterministic parsing of days (aaj/kal/parso, நாளை/நாளை மறுநாள், weekdays, explicit dates), slots in three languages, addresses (line1, landmark, pincode, in both landmark orders), and intents (stop, abuse, discount, off-topic, address, schedule, prepaid, not-ordered, refuse, confirm, deny).
- **Playbooks** (`orchestrator.ts`): one route per intent, a pending action that only executes on confirmation, and a confirmation summary the customer can check.
- **Guard** (`guard.ts`): promise detection in four languages with a refusal allowance, injection detection.
- **LLM** (optional): a single adapter that may phrase replies; it cannot choose actions, and its output passes the same guard.

## Safety

- PII masking (`masking.ts`) for names, phones and addresses; structured logs (`logger.ts`) scrub every string field.
- STOP first, in four languages, then opt-out write, one confirmation, closed.
- One reminder, then `handed_off`.
- No refund, discount or free-delivery text can leave the process.

## Deployment

Vercel serverless (`api/index.ts`) with Postgres on Neon. `vercel.json` rewrites everything to the handler. Reminders run from a cron route; the eval hooks are behind `EVAL_HOOKS_ENABLED`. See `docs/deploy.md`.

## Tests

`node --test tests/*.test.ts` - unit, contract, integration against an in-memory TMS that loses responses and fails reads, and adversarial cases. Live tests are opt-in with `RUN_LIVE_TMS=1`.
