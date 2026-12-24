import { test } from "node:test";
import assert from "node:assert/strict";
import { clampToWindow, deliveryWindow, nextAllowedDay, weekdayName, humanDate } from "../src/agent/dates.ts";

test("the window is today to three days ahead in IST, without Sundays", () => {
  const window = deliveryWindow(new Date("2026-12-23T09:00:00Z"));
  assert.deepEqual(window.allowed, ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
});

test("IST is respected near midnight UTC", () => {
  const window = deliveryWindow(new Date("2026-12-23T20:00:00Z"));
  assert.equal(window.allowed[0], "2026-12-24");
});

test("Sundays are skipped and out-of-range dates clamp", () => {
  const window = deliveryWindow(new Date("2026-12-26T09:00:00Z"));
  assert.deepEqual(window.allowed, ["2026-12-26", "2026-12-28", "2026-12-29"]);
  assert.equal(clampToWindow("2027-01-10", window), "2026-12-29");
  assert.equal(clampToWindow("2026-12-27", window), "2026-12-28");
});

test("helpers", () => {
  const window = deliveryWindow(new Date("2026-12-23T09:00:00Z"));
  assert.equal(humanDate("2026-12-25"), "25 Dec");
  assert.equal(weekdayName("2026-12-25"), "Friday");
  assert.equal(nextAllowedDay(window, "2026-12-23"), "2026-12-24");
});
