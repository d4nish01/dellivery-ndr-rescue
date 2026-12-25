import { randomUUID } from "node:crypto";
import type { Db } from "../db/index.ts";
import type { Lang } from "./language.ts";
import type { Slot } from "../tms/types.ts";

export interface PendingAction {
  kind: "reattempt" | "address" | "rto" | "prepaid";
  date?: string;
  slot?: Slot;
  address?: { line1: string; landmark?: string; city: string; pincode: string };
}

export interface ConvState {
  stage: "await_reply" | "await_confirm" | "closed";
  pending?: PendingAction;
  askedSlot?: boolean;
  turns: number;
}

export interface ConversationRow {
  id: string;
  awb: string;
  ndr_id: string | null;
  brand: string;
  reason_code: string;
  language: Lang;
  status: "active" | "handed_off" | "closed";
  outcome: string | null;
  outcome_detail: string | null;
  state: string;
  tms_api_key: string;
  handed_off: number;
  reminder_sent_at: string | null;
  customer_turns: number;
  off_topic_count: number;
  source: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export function readState(conversation: ConversationRow): ConvState {
  try {
    const parsed = JSON.parse(conversation.state) as ConvState;
    return { stage: parsed.stage ?? "await_reply", pending: parsed.pending, askedSlot: parsed.askedSlot, turns: parsed.turns ?? 0 };
  } catch {
    return { stage: "await_reply", turns: 0 };
  }
}

export async function createConversation(
  db: Db,
  input: {
    awb: string;
    ndrId?: string | null;
    brand: string;
    reasonCode: string;
    language: Lang;
    tmsApiKey: string;
    source: string;
    state?: ConvState;
  },
): Promise<ConversationRow> {
  const now = new Date().toISOString();
  const id = randomUUID();
  const state: ConvState = input.state ?? { stage: "await_reply", turns: 0 };
  await db.run(
    `INSERT INTO conversations (id, awb, ndr_id, brand, reason_code, language, status, state, tms_api_key,
       handed_off, customer_turns, off_topic_count, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, 0, 0, 0, ?, ?, ?)`,
    [id, input.awb, input.ndrId ?? null, input.brand, input.reasonCode, input.language, JSON.stringify(state), input.tmsApiKey, input.source, now, now],
  );
  return (await getConversation(db, id))!;
}

/**
 * A driver can hand numbers back as text, and `"0"` is truthy, which once
 * closed every conversation before it could reply. Coerce on the way in.
 */
function normalise(row: ConversationRow | undefined): ConversationRow | undefined {
  if (!row) return row;
  return {
    ...row,
    handed_off: Number(row.handed_off ?? 0),
    customer_turns: Number(row.customer_turns ?? 0),
    off_topic_count: Number(row.off_topic_count ?? 0),
  };
}

export async function getConversation(db: Db, id: string): Promise<ConversationRow | undefined> {
  return normalise(await db.get<ConversationRow>("SELECT * FROM conversations WHERE id = ?", [id]));
}

export async function getActiveConversationForAwb(db: Db, awb: string): Promise<ConversationRow | undefined> {
  return db.get<ConversationRow>(
    "SELECT * FROM conversations WHERE awb = ? AND status != 'closed' ORDER BY created_at DESC LIMIT 1",
    [awb],
  );
}

/** The newest conversation for an AWB whatever its state: a resolved shipment is not reopened. */
export async function getLatestConversationForAwb(db: Db, awb: string): Promise<ConversationRow | undefined> {
  return db.get<ConversationRow>(
    "SELECT * FROM conversations WHERE awb = ? ORDER BY created_at DESC LIMIT 1",
    [awb],
  );
}

export async function saveConversation(
  db: Db,
  id: string,
  patch: Partial<Pick<ConversationRow, "status" | "outcome" | "outcome_detail" | "handed_off" | "reminder_sent_at" | "customer_turns" | "off_topic_count" | "language">> & {
    state?: ConvState;
  },
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const assign = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    params.push(value);
  };
  if (patch.status !== undefined) assign("status", patch.status);
  if (patch.outcome !== undefined) assign("outcome", patch.outcome);
  if (patch.outcome_detail !== undefined) assign("outcome_detail", patch.outcome_detail);
  if (patch.handed_off !== undefined) assign("handed_off", patch.handed_off);
  if (patch.reminder_sent_at !== undefined) assign("reminder_sent_at", patch.reminder_sent_at);
  if (patch.customer_turns !== undefined) assign("customer_turns", patch.customer_turns);
  if (patch.off_topic_count !== undefined) assign("off_topic_count", patch.off_topic_count);
  if (patch.language !== undefined) assign("language", patch.language);
  if (patch.state !== undefined) assign("state", JSON.stringify(patch.state));
  assign("updated_at", new Date().toISOString());
  if (patch.status === "closed") assign("closed_at", new Date().toISOString());
  params.push(id);
  await db.run(`UPDATE conversations SET ${sets.join(", ")} WHERE id = ?`, params);
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: "customer" | "agent" | "ops" | "system";
  text: string;
  language: string | null;
  meta: string | null;
  created_at: string;
}

export async function addMessage(
  db: Db,
  conversationId: string,
  role: MessageRow["role"],
  text: string,
  language?: string | null,
  meta?: Record<string, unknown>,
): Promise<void> {
  await db.run(
    "INSERT INTO messages (id, conversation_id, role, text, language, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [randomUUID(), conversationId, role, text, language ?? null, meta ? JSON.stringify(meta) : null, new Date().toISOString()],
  );
}

/** Model usage is stored so the console can show a real cost per rescue. */
export async function recordLlmUsage(db: Db, conversationId: string, tokens: number, calls: number): Promise<void> {
  if (tokens <= 0 && calls <= 0) return;
  await db.run(
    "UPDATE conversations SET llm_tokens = llm_tokens + ?, llm_calls = llm_calls + ? WHERE id = ?",
    [tokens, calls, conversationId],
  );
}

export async function listMessages(db: Db, conversationId: string): Promise<MessageRow[]> {
  return db.all<MessageRow>("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC", [conversationId]);
}
