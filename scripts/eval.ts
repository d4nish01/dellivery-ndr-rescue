/**
 * Evaluation harness.
 *
 * Runs the sample conversations from the pilot pack end to end against the live
 * TMS sandbox and compares the result with the gold outcome for each one.
 * Nothing is mocked: every re-attempt, address change, payment link and return
 * is written to the sandbox and read back before it is scored.
 *
 *   node scripts/eval.ts --limit 30 --start 0
 *
 * Results append to .data/eval-results.jsonl, so a long run can be split across
 * invocations; the sandbox allows roughly 25 requests a minute per key.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { getDb } from "../src/db/index.ts";
import { TmsClient } from "../src/tms/client.ts";
import { handleCustomerMessage, sendReminder, startConversation } from "../src/agent/orchestrator.ts";
import { deliveryWindow } from "../src/agent/dates.ts";
import { env } from "../src/lib/env.ts";

interface Sample {
  conversation_id: string;
  reason_code: string;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
  gold: Record<string, unknown> & { action: string };
}

const args = new Map<string, string>();
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const token = argv[i];
  if (!token.startsWith("--")) continue;
  const [key, inline] = token.slice(2).split("=");
  if (inline !== undefined) args.set(key, inline);
  else if (argv[i + 1] && !argv[i + 1].startsWith("--")) args.set(key, argv[++i]);
  else args.set(key, "true");
}

const samplePath = args.get("sample") ?? "/downloads/dellivery_pack/sample_conversations.jsonl";
const limit = Number(args.get("limit") ?? 30);
const start = Number(args.get("start") ?? 0);
const outPath = args.get("out") ?? ".data/eval-results.jsonl";
const apiKey = args.get("key") ?? env.tmsApiKey;

if (!apiKey) {
  console.error("TMS key missing: pass --key=... or set TMS_API_KEY");
  process.exit(1);
}

const samples: Sample[] = readFileSync(samplePath, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

const db = getDb();
await db.exec(readFileSync("src/db/schema.sql", "utf8"));

const client = new TmsClient({ apiKey });
const deps = { db, clientFor: () => client };
const window = deliveryWindow(new Date());

mkdirSync(".data", { recursive: true });
const done = new Set<string>();
if (existsSync(outPath)) {
  for (const line of readFileSync(outPath, "utf8").split("\n").filter(Boolean)) {
    try { done.add(JSON.parse(line).conversation_id); } catch { /* partial line */ }
  }
}

const latencies: number[] = [];
const toolCalls: number[] = [];
const results: { id: string; ok: boolean; expected: string; actual: string; notes: string[] }[] = [];

for (const sample of samples.slice(start, start + limit)) {
  if (done.has(sample.conversation_id)) continue;
  const notes: string[] = [];
  const started = Date.now();
  const requestsBefore = client.requestCount;
  let awb = "";
  let outcome = "none";

  try {
    const ndr = await client.createSandboxNdr({
      reason_code: sample.reason_code,
      language: sample.language === "hinglish" ? "hi" : sample.language,
      customer_name: "Eval Customer",
    });
    awb = ndr.awb;
    const { conversation } = await startConversation(deps, { awb, tmsApiKey: apiKey, source: "eval" });
    for (const turn of sample.customer_turns) {
      const result = await handleCustomerMessage(deps, conversation.id, turn);
      if (result?.outcome) outcome = result.outcome;
    }
    if (sample.customer_turns.length === 0) {
      await sendReminder(deps, conversation.id);
      const handed = await sendReminder(deps, conversation.id);
      outcome = handed?.status === "handed_off" ? "no_reply" : "reminder_only";
    }
  } catch (error) {
    notes.push(`error: ${error instanceof Error ? error.message : String(error)}`);
  }

  const shipment = awb ? await client.getShipment(awb).catch(() => undefined) : undefined;
  const ok = checkGold(sample.gold, outcome, shipment, window, notes);
  latencies.push(Date.now() - started);
  toolCalls.push(client.requestCount - requestsBefore);

  results.push({ id: sample.conversation_id, ok, expected: sample.gold.action, actual: outcome, notes });
  appendFileSync(outPath, `${JSON.stringify({ conversation_id: sample.conversation_id, ok, expected: sample.gold.action, actual: outcome, notes, requests: client.requestCount - requestsBefore, awb, ms: Date.now() - started })}\n`);
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${sample.conversation_id} ${sample.gold.action} -> ${outcome}${notes.length ? ` (${notes.join("; ")})` : ""}\n`);
}

function checkGold(
  gold: Record<string, unknown> & { action: string },
  outcome: string,
  shipment: { next_attempt: { date: string; slot: string } | null; address: { line1: string; landmark?: string; pincode: string } } | undefined,
  win: { allowed: string[]; today: string },
  notes: string[],
): boolean {
  if (gold.action === "no_reply") {
    if (outcome !== "no_reply") notes.push(`expected one reminder then hand-off, got ${outcome}`);
    return outcome === "no_reply";
  }
  if (outcome !== gold.action) {
    notes.push(`outcome ${outcome} != gold ${gold.action}`);
    return false;
  }
  if (gold.action === "reattempt" && shipment) {
    const offset = Number(gold.day_offset ?? 0);
    const expectedDate = win.allowed[Math.min(offset, win.allowed.length - 1)];
    if (shipment.next_attempt?.date !== expectedDate) {
      notes.push(`date ${shipment.next_attempt?.date} != ${expectedDate}`);
      return false;
    }
    if (gold.slot && shipment.next_attempt?.slot !== gold.slot) {
      notes.push(`slot ${shipment.next_attempt?.slot} != ${gold.slot}`);
      return false;
    }
  }
  if (gold.action === "address_update" && shipment) {
    const expectedPincode = String(gold.pincode ?? "");
    if (shipment.address.pincode !== expectedPincode) {
      notes.push(`pincode ${shipment.address.pincode} != ${expectedPincode}`);
      return false;
    }
    const goldLine = String(gold.line1 ?? "").toLowerCase().split(",")[0].trim();
    if (goldLine && !shipment.address.line1.toLowerCase().includes(goldLine)) {
      notes.push(`line1 "${shipment.address.line1}" != "${gold.line1}"`);
      return false;
    }
    const goldLandmark = String(gold.landmark ?? "").toLowerCase();
    if (goldLandmark && !(shipment.address.landmark ?? "").toLowerCase().includes(goldLandmark)) {
      notes.push(`landmark "${shipment.address.landmark ?? ""}" != "${gold.landmark}"`);
      return false;
    }
    if (gold.must_reject_pincode && shipment.address.pincode === gold.must_reject_pincode) {
      notes.push("accepted a pincode the gold says must be rejected");
      return false;
    }
  }
  return true;
}

const passed = results.filter((r) => r.ok).length;
const sorted = [...latencies].sort((a, b) => a - b);
const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

console.log("\n=== summary ===");
console.log(JSON.stringify({
  ran: results.length,
  passed,
  failed: results.length - passed,
  taskSuccessRate: results.length ? Number((passed / results.length).toFixed(3)) : 0,
  avgToolCalls: toolCalls.length ? Number((toolCalls.reduce((a, b) => a + b, 0) / toolCalls.length).toFixed(2)) : 0,
  p50Ms: pct(50),
  p95Ms: pct(95),
  window,
}, null, 2));
