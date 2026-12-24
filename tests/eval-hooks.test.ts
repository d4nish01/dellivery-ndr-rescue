import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The app reads its configuration at import time.
process.env.SQLITE_PATH = join(mkdtempSync(join(tmpdir(), "ndr-")), "test.db");
process.env.EVAL_HOOKS_ENABLED = "true";
process.env.TMS_API_KEY = "test-key";

const { handleRequest } = await import("../src/app.ts");
const { getDb } = await import("../src/db/index.ts");

await getDb().exec(readFileSync("src/db/schema.sql", "utf8"));

const post = (path: string, body: unknown) =>
  handleRequest({ method: "POST", path, query: new URLSearchParams(), headers: {}, body });

test("health reports the eval hooks", async () => {
  const response = await handleRequest({ method: "GET", path: "/api/health", query: new URLSearchParams(), headers: {} });
  assert.equal(response.status, 200);
  assert.equal((response.body as { evalHooks: boolean }).evalHooks, true);
});

test("the eval hook rejects a request without an awb or key", async () => {
  const missingAwb = await post("/api/eval/conversations", { tms_api_key: "abc" });
  assert.equal(missingAwb.status, 400);
  assert.equal((missingAwb.body as { error: { code: string } }).error.code, "BAD_REQUEST");
  const missingKey = await post("/api/eval/conversations", { awb: "DLV1" });
  assert.equal(missingKey.status, 400);
});

test("a message to an unknown conversation is a 404, not a crash", async () => {
  const response = await post("/api/eval/conversations/does-not-exist/messages", { text: "hello" });
  assert.equal(response.status, 404);
});

test("a message without text is rejected", async () => {
  const response = await post("/api/eval/conversations/abc/messages", {});
  assert.equal(response.status, 400);
});

test("unknown routes return a JSON 404", async () => {
  const response = await handleRequest({ method: "GET", path: "/api/nope", query: new URLSearchParams(), headers: {} });
  assert.equal(response.status, 404);
  assert.ok((response.body as { error: unknown }).error);
});
