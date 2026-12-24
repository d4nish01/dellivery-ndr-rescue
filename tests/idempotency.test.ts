import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveIdempotencyKey } from "../src/tms/idempotency.ts";

test("the same decision always produces the same key", () => {
  const a = deriveIdempotencyKey("DLV1", "reattempt", { date: "2026-12-25", slot: "morning" });
  const b = deriveIdempotencyKey("DLV1", "reattempt", { slot: "morning", date: "2026-12-25" });
  assert.equal(a, b);
});

test("a different decision produces a different key", () => {
  assert.notEqual(
    deriveIdempotencyKey("DLV1", "reattempt", { date: "2026-12-25", slot: "morning" }),
    deriveIdempotencyKey("DLV1", "reattempt", { date: "2026-12-25", slot: "evening" }),
  );
});

test("shipment and action are part of the key", () => {
  const base = deriveIdempotencyKey("DLV1", "reattempt", { date: "2026-12-25", slot: "morning" });
  assert.notEqual(base, deriveIdempotencyKey("DLV2", "reattempt", { date: "2026-12-25", slot: "morning" }));
  assert.notEqual(base, deriveIdempotencyKey("DLV1", "address", { date: "2026-12-25", slot: "morning" }));
});

test("keys are safe header values", () => {
  assert.match(deriveIdempotencyKey("DLV1", "rto", { reason: "customer refused, ünïcode" }), /^ndr-rto-[a-f0-9]{40}$/);
});
