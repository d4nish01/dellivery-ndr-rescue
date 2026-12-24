import { createHash } from "node:crypto";

export type ActionName = "reattempt" | "address" | "payment_mode" | "rto" | "opt_out";

/**
 * The key is derived from the shipment, the action and the intent, never from
 * the attempt. That is the whole safety property: a retry after a lost
 * response reuses the key and the TMS dedupes it, while a genuinely new
 * decision (a different date, a corrected pincode) gets a new key and is
 * allowed through. Verified against the sandbox: same key replays the first
 * response, a new key with an identical body appends a second timeline entry.
 */
export function deriveIdempotencyKey(awb: string, action: ActionName, intent: Record<string, unknown>): string {
  const canonical = canonicalise(intent);
  const digest = createHash("sha256").update(`${awb}|${action}|${canonical}`).digest("hex");
  return `ndr-${action}-${digest.slice(0, 40)}`;
}

function canonicalise(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalise).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalise(v)}`).join(",")}}`;
}
