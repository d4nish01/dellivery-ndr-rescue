# Walkthrough script (20 minutes)

For the recorded interview. Times are cumulative.

## 0:00 - The problem (2 min)

"About 18% of cash-on-delivery shipments fail on the first attempt. Dellivery has forty people in Gurugram calling those customers from a spreadsheet. They reach about a third, and by then the parcel is usually already going back, which costs the brand ₹150-200. I built an agent that reaches every customer on chat within minutes, fixes what can be fixed, and writes the result back into the courier system exactly once."

## 2:00 - Live demo (4 min)

1. Open `/ops.html`. Point at the metric tiles: NDR events, contacted, rescued, returns, write-backs (with the reconciled count), cost per rescue. "Ritu asked for cost per rescue under ₹10; this is where she sees it."
2. Filter by reason and city. Click a row.
3. In the drawer: the transcript, then **write-backs** with their idempotency keys, then the **courier timeline** straight from the TMS.
4. Open `/chat.html?awb=...` and have a conversation in Hinglish or Tamil: "parso subah theek hai" → the agent confirms the date and slot → "haan sahi hai" → the booking appears in the timeline.
5. Type `STOP` in another conversation: one confirmation, the conversation closes, the shipment shows `opted_out: true`.

## 6:00 - The code tour (3 min)

- `src/app.ts` - one request handler, two adapters (`src/server.ts`, `api/index.ts`). No framework.
- `src/routes/` - ops API; `src/app.ts` mounts the two eval hooks the brief specifies.
- `src/agent/orchestrator.ts` - the playbooks: intent in, decision out, TMS write before the reply.
- `src/agent/nlu.ts` - deterministic parsing of days, slots and addresses in three languages.

## 9:00 - The write path (4 min) - the part that decides the mark

"The dangerous part of this project is not the conversation, it is the write."

1. `src/tms/idempotency.ts`: the key is `sha256(awb | action | decision)`, never the attempt.
2. `src/tms/actions.ts`: replay short-circuit → send → on 5xx or timeout, **read the shipment back** and check the expected state → only then resend with the same key.
3. Show the sandbox evidence: a new key with an identical body appends a second `REATTEMPT_SCHEDULED`; the same key replays and adds nothing. "That is why the key comes from the decision."
4. `tests/actions.test.ts`: the reconciliation test where the write lands and the response is lost.

## 13:00 - Safety (3 min)

- `src/agent/guard.ts`: promise detection in four languages, with a refusal allowance so "I cannot offer a discount" is allowed while "10% off" is blocked; injection detection.
- `src/lib/masking.ts` and `logger.ts`: PII masked before anything reaches a model or a log.
- `STOP` is matched before any other route and calls the opt-out endpoint; after that the conversation answers nothing.
- `tests/agent-flow.test.ts` and `tests/guard.test.ts` prove each of these.

## 16:00 - Tests and evaluation (2 min)

`node --test tests/*.test.ts` - 67 tests, no network, including 24 phrasings the pilot pack does not contain. `node scripts/eval.ts` replays the pack's sample conversations against the live sandbox and scores each against its gold outcome: all 300 conversations match after a prepaid change (the switch to prepaid now also books the next-day retry, so the parcel keeps moving), with three that failed on a first pass and were fixed and re-run (two multilingual apologies that corrected only the pincode, and one "suggest me a phone" read as a delivery message). Say 300 of 300 and name those three fixes - they are the most convincing part of the story.

## 18:00 - Trade-offs (2 min)

- The playbook is primary and the model is optional: behaviour stays testable and the live link survives a missing key.
- Zero dependencies: nothing to install or build, fast cold starts, every line explainable. The cost is a hand-written UI.
- Re-attempt dates come only from the TMS window; anything later goes to the desk.

## Likely questions

**Why not let the model drive?** Because hidden tests and safety are decided by behaviour, and a model cannot be regression-tested the same way. The model still phrases replies when a key is configured.

**What happens if the TMS is down?** Reads retry with jitter, writes are reconciled when the TMS comes back, and the console shows the last known state rather than an error page.

**What if two customers get the same AWB?** One conversation per AWB: a resolved shipment keeps its conversation instead of being reopened.

**How do you know a write landed?** The shipment itself: `next_attempt`, the address, `PREPAID_PENDING`, `RTO_CONFIRMED`, `opted_out`. Not the HTTP status alone.

**Where would this break in production?** Volume: polling 2,000 events at 50 per page is 40 requests, so a real deployment needs a queue and a per-tenant budget. The cursor is already there for it.
