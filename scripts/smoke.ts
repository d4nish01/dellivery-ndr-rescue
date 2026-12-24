/**
 * Post-deploy smoke test:
 *   node scripts/smoke.ts https://your-app.vercel.app <tms_api_key>
 * Exercises the two hooks the brief specifies plus one real conversation.
 */
import { env } from "../src/lib/env.ts";

const base = (process.argv[2] ?? "").replace(/\/$/, "");
const key = process.argv[3] ?? env.tmsApiKey;
if (!base || !key) {
  console.error("usage: node scripts/smoke.ts <base-url> <tms-api-key>");
  process.exit(1);
}

const results: { check: string; ok: boolean }[] = [];
const record = (check: string, ok: boolean, detail?: string) => {
  results.push({ check, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${check}${detail ? ` - ${detail}` : ""}`);
};

async function call(path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

const health = await call("/api/health");
record("health", health.status === 200 && health.body.ok === true, JSON.stringify(health.body));

const created = await fetch("https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/ndr", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
  body: JSON.stringify({ reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Smoke Test" }),
}).then((r) => r.json());
record("sandbox ndr created", Boolean(created.awb), created.awb);

const conversation = await call("/api/eval/conversations", { awb: created.awb, tms_api_key: key });
record("eval hook creates a conversation", conversation.status === 201 && Boolean(conversation.body.id), conversation.body.id);

const turn = await call(`/api/eval/conversations/${conversation.body.id}/messages`, { text: "Tomorrow morning works" });
record("eval hook answers a message", turn.status === 200 && (turn.body.replies?.length ?? 0) > 0, JSON.stringify(turn.body.replies ?? []).slice(0, 120));

const confirm = await call(`/api/eval/conversations/${conversation.body.id}/messages`, { text: "Yes, correct" });
record("conversation reaches an outcome", Boolean(confirm.body.outcome), confirm.body.outcome);

const shipped = await fetch(`https://d2fx6o52qv8n2b.cloudfront.net/v1/shipments/${created.awb}`, {
  headers: { Authorization: `Bearer ${key}` },
}).then((r) => r.json());
record("TMS shows the re-attempt", Boolean(shipped.next_attempt), JSON.stringify(shipped.next_attempt));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
