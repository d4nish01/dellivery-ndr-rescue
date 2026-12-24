import { test } from "node:test";
import assert from "node:assert/strict";
import { createTestDb } from "../src/db/index.ts";
import { performAction } from "../src/tms/actions.ts";
import { verify } from "../src/tms/verify.ts";
import { TmsApiError, type Shipment } from "../src/tms/types.ts";
import type { TmsClient } from "../src/tms/client.ts";

function shipment(overrides: Partial<Shipment> = {}): Shipment {
  return {
    awb: "DLV1",
    brand: "Wakefit",
    status: "NDR",
    payment_mode: "COD",
    cod_amount: 499,
    address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" },
    next_attempt: null,
    opted_out: false,
    timeline: [{ at: "2026-12-23T10:00:00Z", event: "DELIVERY_FAILED", detail: "CUSTOMER_NOT_REACHABLE" }],
    ...overrides,
  };
}

/** A TMS stub that can apply a write and then lose the response. */
function stubClient(options: { loseResponseTimes?: number; failReads?: number; rejectWith?: TmsApiError }) {
  let state = shipment();
  const writes: string[] = [];
  let lose = options.loseResponseTimes ?? 0;
  let failReads = options.failReads ?? 0;
  const client = {
    async scheduleReattempt(_awb: string, input: { date: string; slot: string; note?: string }, key: string) {
      writes.push(key);
      if (options.rejectWith) throw options.rejectWith;
      if (!state.next_attempt) {
        state = { ...state, status: "REATTEMPT_SCHEDULED", next_attempt: { date: input.date, slot: input.slot as never } };
        state.timeline.push({ at: new Date().toISOString(), event: "REATTEMPT_SCHEDULED", detail: `${input.date} ${input.slot}` });
      }
      if (lose > 0) { lose--; throw new Error("Upstream timeout"); }
      return state;
    },
    async getShipment() {
      if (failReads > 0) { failReads--; throw new Error("Upstream timeout"); }
      return state;
    },
  } as unknown as TmsClient;
  return { client, writes, state: () => state };
}

const request = {
  awb: "DLV1",
  action: "reattempt" as const,
  intent: { date: "2026-12-25", slot: "morning" },
  body: { date: "2026-12-25", slot: "morning" },
  verify: verify.reattempt("2026-12-25", "morning"),
};

test("a successful write is recorded once", async () => {
  const db = await createTestDb();
  const { client, writes } = stubClient({});
  const result = await performAction({ db, client }, request);
  assert.equal(result.ok, true);
  assert.equal(result.status, "succeeded");
  const rows = await db.all<{ status: string }>("SELECT status FROM tms_actions");
  assert.deepEqual(rows.map((r) => r.status), ["succeeded"]);
  assert.equal(writes.length, 1);
});

test("the same decision is never written twice", async () => {
  const db = await createTestDb();
  const { client, writes } = stubClient({});
  await performAction({ db, client }, request);
  const replay = await performAction({ db, client }, request);
  assert.equal(replay.ok, true);
  assert.equal(replay.status, "replayed");
  assert.equal(writes.length, 1, "a replay must not touch the TMS");
});

test("a lost response is reconciled, not retried", async () => {
  const db = await createTestDb();
  const { client, writes, state } = stubClient({ loseResponseTimes: 1 });
  const result = await performAction({ db, client }, request);
  assert.equal(result.ok, true);
  assert.equal(result.status, "reconciled");
  assert.equal(writes.length, 1, "reconciliation must not send a second write");
  assert.equal(state().timeline.filter((e) => e.event === "REATTEMPT_SCHEDULED").length, 1);
});

test("when the write did not land, the same key is retried", async () => {
  const db = await createTestDb();
  let failFirstWrite = true;
  let state = shipment();
  const keys: string[] = [];
  const client = {
    async scheduleReattempt(_awb: string, input: { date: string; slot: string }, key: string) {
      keys.push(key);
      if (failFirstWrite) { failFirstWrite = false; throw new Error("Upstream timeout"); }
      state = { ...state, status: "REATTEMPT_SCHEDULED", next_attempt: { date: input.date, slot: input.slot as never } };
      state.timeline.push({ at: new Date().toISOString(), event: "REATTEMPT_SCHEDULED", detail: `${input.date} ${input.slot}` });
      return state;
    },
    async getShipment() { return state; },
  } as unknown as TmsClient;

  const result = await performAction({ db, client }, request);
  assert.equal(result.ok, true);
  assert.equal(result.status, "succeeded");
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], "the retry must reuse the same idempotency key");
});

test("a rejection from the TMS is not retried", async () => {
  const db = await createTestDb();
  const { client, writes } = stubClient({ rejectWith: new TmsApiError(422, "BAD_DATE", "date must be between today and three days ahead") });
  const result = await performAction({ db, client }, request);
  assert.equal(result.ok, false);
  assert.equal(result.status, "rejected");
  assert.equal(writes.length, 1);
  const row = await db.get<{ status: string; error: string }>("SELECT status, error FROM tms_actions");
  assert.equal(row?.status, "failed");
  assert.match(row?.error ?? "", /BAD_DATE|date must be/);
});
