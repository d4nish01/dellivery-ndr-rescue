/**
 * Live sandbox tests. Opt in with RUN_LIVE_TMS=1 and a TMS_API_KEY:
 *   RUN_LIVE_TMS=1 TMS_API_KEY=tms_... node --test tests/live/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TmsClient } from "../../src/tms/client.ts";
import { env } from "../../src/lib/env.ts";

const live = process.env.RUN_LIVE_TMS === "1" && Boolean(env.tmsApiKey);
const client = live ? new TmsClient({ apiKey: env.tmsApiKey }) : undefined;

test("the feed paginates at fifty per page", { skip: !live }, async () => {
  const page = await client!.listNdr({ status: "open", page: 1, perPage: 50 });
  assert.equal(page.data.length, 50);
  assert.equal(page.per_page, 50);
  assert.ok(page.total >= 50);
});

test("a shipment carries a timeline", { skip: !live }, async () => {
  const page = await client!.listNdr({ status: "open", page: 1, perPage: 1 });
  const shipment = await client!.getShipment(page.data[0].awb);
  assert.equal(shipment.awb, page.data[0].awb);
  assert.ok(Array.isArray(shipment.timeline));
});

test("the same idempotency key never books twice", { skip: !live }, async () => {
  const ndr = await client!.createSandboxNdr({ reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Live Test" });
  const key = `live-${Date.now()}`;
  const window = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const first = await client!.scheduleReattempt(ndr.awb, { date: window, slot: "morning" }, key);
  const replay = await client!.scheduleReattempt(ndr.awb, { date: window, slot: "morning" }, key);
  assert.deepEqual(first.next_attempt, replay.next_attempt);
  const shipment = await client!.getShipment(ndr.awb);
  assert.equal(shipment.timeline.filter((event) => event.event === "REATTEMPT_SCHEDULED").length, 1);
});

test("an unserved pincode is rejected", { skip: !live }, async () => {
  const ndr = await client!.createSandboxNdr({ reason_code: "ADDRESS_ISSUE", language: "en", customer_name: "Live Test" });
  await assert.rejects(
    () => client!.updateAddress(ndr.awb, { line1: "1 Test Road", city: "Mumbai", pincode: "999999" }, `live-addr-${Date.now()}`),
    /NOT_SERVICEABLE|rejected/i,
  );
});
