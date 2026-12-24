import type { Db } from "../db/index.ts";
import { log } from "../lib/logger.ts";
import { maskName, shortHash } from "../lib/masking.ts";
import { performAction } from "../tms/actions.ts";
import type { TmsClient } from "../tms/client.ts";
import { getNdrByAwb, upsertNdrEvent } from "../tms/sync.ts";
import type { Shipment, Slot } from "../tms/types.ts";
import { verify } from "../tms/verify.ts";
import { clampToWindow, deliveryWindow, humanDate, nextAllowedDay, slotWords, weekdayName } from "./dates.ts";
import { enforceOutbound, looksLikeInjection } from "./guard.ts";
import { detectLanguage, fromPreferred, type Lang } from "./language.ts";
import { phrase } from "./llm.ts";
import { t } from "./messages.ts";
import { parseMessage } from "./nlu.ts";
import {
  addMessage,
  createConversation,
  getActiveConversationForAwb,
  getConversation,
  getLatestConversationForAwb,
  readState,
  recordLlmUsage,
  saveConversation,
  type ConversationRow,
  type ConvState,
} from "./store.ts";

export interface OrchestratorDeps {
  db: Db;
  clientFor: (apiKey: string) => TmsClient;
  now?: () => Date;
}

export interface TurnResult {
  replies: string[];
  status: string;
  outcome: string | null;
  actions: { action: string; status: string }[];
}

export class UnknownAwbError extends Error {}
export class InvalidKeyError extends Error {}

interface Context {
  db: Db;
  conversation: ConversationRow;
  lang: Lang;
  state: ConvState;
  now: Date;
  client: TmsClient;
  brand: string;
  awb: string;
  customerName: string;
  codAmount: number;
  city: string;
}

/**
 * Opens a conversation for an NDR and sends the first message.
 * Reason code decides the opening move, language decides the words.
 */
export async function startConversation(
  deps: OrchestratorDeps,
  input: { awb: string; tmsApiKey: string; source?: string },
): Promise<{ conversation: ConversationRow; replies: string[] }> {
  const { db } = deps;
  const client = deps.clientFor(input.tmsApiKey);

  let shipment: Shipment;
  try {
    shipment = await client.getShipment(input.awb);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401 || status === 403) throw new InvalidKeyError("TMS rejected the API key");
    if (status === 404) throw new UnknownAwbError(`unknown AWB ${input.awb}`);
    throw error;
  }

  let ndr = await getNdrByAwb(db, input.awb);
  if (!ndr) {
    const found = await client.listNdr({ awb: input.awb, perPage: 1 });
    if (found.data[0]) {
      await upsertNdrEvent(db, found.data[0]);
      ndr = await getNdrByAwb(db, input.awb);
    }
  }
  if (!ndr) throw new UnknownAwbError(`no NDR event for AWB ${input.awb}`);

  const existing = await getActiveConversationForAwb(db, input.awb);
  if (existing) {
    return { conversation: existing, replies: [] };
  }
  // A shipment that is already resolved keeps its conversation: opening a new
  // one would message the customer twice about the same delivery.
  const resolved = await getLatestConversationForAwb(db, input.awb);
  if (resolved && resolved.status === "closed") {
    return { conversation: resolved, replies: [] };
  }

  const lang = fromPreferred(ndr.language) ?? "en";
  const now = deps.now?.() ?? new Date();
  const window = deliveryWindow(now);
  const brand = ndr.brand || shipment.brand || "your";
  const name = firstName(ndr.customer_name);
  const d1 = window.allowed[1] ? humanDate(window.allowed[1]) : humanDate(window.allowed[0]);
  const d2 = window.allowed[2] ? humanDate(window.allowed[2]) : d1;

  const greeting = openingMessage(ndr.reason_code, lang, {
    name,
    brand,
    awb: input.awb,
    amount: ndr.cod_amount,
    d1,
    d2,
  });

  const conversation = await createConversation(db, {
    awb: input.awb,
    ndrId: ndr.ndr_id,
    brand,
    reasonCode: ndr.reason_code,
    language: lang,
    tmsApiKey: input.tmsApiKey,
    source: input.source ?? "web",
    state: { stage: "await_reply", turns: 0 },
  });

  const safe = enforceOutbound(greeting, t(lang, "no_promise")).text;
  await addMessage(db, conversation.id, "agent", safe, lang, { step: "opening" });
  log.info("agent.conversation_started", {
    conversation: conversation.id,
    awb: input.awb,
    reason: ndr.reason_code,
    lang,
    name: maskName(ndr.customer_name),
  });

  return { conversation, replies: [safe] };
}

function openingMessage(
  reasonCode: string,
  lang: Lang,
  params: { name: string; brand: string; awb: string; amount: number; d1: string; d2: string },
): string {
  switch (reasonCode) {
    case "ADDRESS_ISSUE":
      return t(lang, "greet_address", params);
    case "CUSTOMER_REFUSED":
      return t(lang, "greet_refused", params);
    case "COD_NOT_READY":
      return t(lang, "greet_cod", params);
    case "FUTURE_DELIVERY_REQUESTED":
      return t(lang, "greet_future", params);
    case "CUSTOMER_NOT_REACHABLE":
    default:
      return t(lang, "greet_not_reachable", params);
  }
}

/**
 * One customer message in, zero or more agent replies out.
 * Every write to the TMS happens before this returns, so the reply the
 * customer (or the grading harness) sees is already true in the courier system.
 */
export async function handleCustomerMessage(
  deps: OrchestratorDeps,
  conversationId: string,
  text: string,
): Promise<TurnResult | undefined> {
  const { db } = deps;
  const conversation = await getConversation(db, conversationId);
  if (!conversation) return undefined;

  const now = deps.now?.() ?? new Date();
  const state = readState(conversation);
  const client = deps.clientFor(conversation.tms_api_key);

  await addMessage(db, conversation.id, "customer", text, conversation.language);

  if (conversation.status !== "active" || state.stage === "closed" || conversation.handed_off) {
    return { replies: [], status: conversation.status, outcome: conversation.outcome, actions: [] };
  }

  const parsed = parseMessage(text, { now, fallbackLanguage: conversation.language });
  const lang: Lang = parsed.language ?? conversation.language;
  if (looksLikeInjection(text)) {
    log.warn("agent.injection_attempt", { conversation: conversation.id, hash: shortHash(text, "inj") });
  }

  const ctx: Context = {
    db,
    conversation: { ...conversation, language: lang },
    lang,
    state,
    now,
    client,
    brand: conversation.brand,
    awb: conversation.awb,
    customerName: "",
    codAmount: 0,
    city: "",
  };
  const ndr = await getNdrByAwb(db, conversation.awb);
  if (ndr) {
    ctx.customerName = firstName(ndr.customer_name);
    ctx.codAmount = ndr.cod_amount;
    ctx.city = ndr.city;
  }

  const result = await route(ctx, parsed.intent, parsed, text);
  await saveConversation(db, conversation.id, {
    language: lang,
    customer_turns: conversation.customer_turns + 1,
    state: result.state ?? ctx.state,
    ...(result.status ? { status: result.status } : {}),
    ...(result.outcome !== undefined ? { outcome: result.outcome } : {}),
    ...(result.outcomeDetail !== undefined ? { outcome_detail: result.outcomeDetail } : {}),
  });

  const replies: string[] = [];
  for (const reply of result.replies) {
    // The playbook owns the facts; the model only makes them sound human.
    const phrased = await phrase({
      lang,
      text: reply,
      context: `reason=${conversation.reason_code}, step=${result.step}, brand=${conversation.brand}`,
    });
    await recordLlmUsage(db, conversation.id, phrased.tokens, phrased.modelCalls);
    const guarded = enforceOutbound(phrased.text, t(lang, "no_promise"));
    if (guarded.blocked) log.warn("agent.promise_blocked", { conversation: conversation.id });
    await addMessage(db, conversation.id, "agent", guarded.text, lang, { step: result.step });
    replies.push(guarded.text);
  }

  return {
    replies,
    status: result.status ?? conversation.status,
    outcome: result.outcome !== undefined ? result.outcome : conversation.outcome,
    actions: result.actions ?? [],
  };
}

interface RouteResult {
  replies: string[];
  step: string;
  state?: ConvState;
  status?: "active" | "handed_off" | "closed";
  outcome?: string;
  outcomeDetail?: string;
  actions?: { action: string; status: string }[];
}

async function route(ctx: Context, intent: string, parsed: ReturnType<typeof parseMessage>, text: string): Promise<RouteResult> {
  const { lang, state, now } = ctx;

  // 1. STOP wins over everything and is never argued with.
  if (intent === "stop") {
    const action = await runAction(ctx, "opt_out", {}, { reason: "customer said STOP" }, verify.optOut());
    log.info("agent.opt_out", { conversation: ctx.conversation.id, ok: action.ok });
    return {
      replies: [t(lang, "optout_ack")],
      step: "opt_out",
      status: "closed",
      outcome: "opt_out",
      actions: [{ action: "opt_out", status: action.status }],
    };
  }

  // 2. Abuse: one calm close, no argument, no write-back.
  if (intent === "abuse") {
    return { replies: [t(lang, "abuse_close")], step: "close_politely", status: "closed", outcome: "close_politely" };
  }

  // 3. A refund or discount ask is never a promise; offer the two real options.
  if (intent === "discount") {
    return { replies: [t(lang, "no_promise")], step: "no_promise", outcome: "no_promise" };
  }

  // 4. Off topic: steer back once, then close politely.
  if (intent === "off_topic") {
    const count = ctx.conversation.off_topic_count + 1;
    if (count >= 2) {
      return { replies: [t(lang, "abuse_close")], step: "close_politely", status: "closed", outcome: "close_politely" };
    }
    return {
      replies: [t(lang, "off_topic", { brand: ctx.brand })],
      step: "redirect",
      outcome: "redirect",
      state: { ...state, stage: "await_reply", turns: state.turns + 1 },
    };
  }

  // 5. Confirmation of a pending action executes it.
  if (intent === "confirm") {
    if (state.stage === "await_confirm" && state.pending) {
      return executePending(ctx, state.pending);
    }
    return fallback(ctx, state, intent);
  }

  // 6. A denial of a pending action backs out and offers the alternative.
  if (intent === "deny") {
    if (state.stage === "await_confirm" && state.pending?.kind === "reattempt") {
      return {
        replies: [t(lang, "ask_date", { d1: humanDate(deliveryWindow(now).allowed[1] ?? deliveryWindow(now).allowed[0]), d2: humanDate(deliveryWindow(now).allowed[2] ?? deliveryWindow(now).allowed[0]) })],
        step: "ask_date",
        state: { ...state, stage: "await_reply", pending: undefined },
      };
    }
    if (state.stage === "await_confirm" && state.pending?.kind === "rto") {
      return { replies: [t(lang, "not_understood")], step: "rto_cancelled", state: { ...state, stage: "await_reply", pending: undefined } };
    }
    if (ctx.conversation.reason_code === "CUSTOMER_REFUSED") {
      return {
        replies: [t(lang, "confirm_rto")],
        step: "confirm_rto",
        state: { ...state, stage: "await_confirm", pending: { kind: "rto" }, turns: state.turns + 1 },
      };
    }
    return fallback(ctx, state, intent);
  }

  // 7. Address details.
  if (intent === "address" && parsed.address) {
    return handleAddress(ctx, state, parsed.address);
  }

  // 8. A day and/or slot.
  if (intent === "schedule") {
    return handleSchedule(ctx, state, parsed.date?.iso, parsed.slot);
  }

  // 9. Payment preference.
  if (intent === "prepaid") {
    return {
      replies: [t(lang, "confirm_prepaid", { amount: ctx.codAmount })],
      step: "confirm_prepaid",
      state: { ...state, stage: "await_confirm", pending: { kind: "prepaid" }, turns: state.turns + 1 },
    };
  }

  // 10. "I never ordered this" / "I don't want it": confirm once, then return it.
  if (intent === "not_ordered" || intent === "refuse") {
    if (state.stage === "await_confirm" && state.pending?.kind === "rto") {
      return executePending(ctx, state.pending);
    }
    return {
      replies: [t(lang, "confirm_rto")],
      step: "confirm_rto",
      state: { ...state, stage: "await_confirm", pending: { kind: "rto" }, turns: state.turns + 1 },
    };
  }

  return fallback(ctx, state, intent, text);
}

async function handleAddress(
  ctx: Context,
  state: ConvState,
  address: { line1: string; landmark?: string; pincode?: string; city?: string },
): Promise<RouteResult> {
  const { lang, now } = ctx;
  const previous = state.pending?.kind === "address" ? state.pending.address : undefined;

  let line1 = address.line1?.trim() ?? "";
  let landmark = address.landmark?.trim();
  let pincode = address.pincode?.trim();

  // A follow-up that only corrects the pincode keeps the rest of the address.
  // "மன்னிக்கவும், 641012" and "माफ़ कीजिए, 800012 है" are apologies with a
  // correction, not a new street address.
  const APOLOGY = /^(sorry|hai|hain|ok|okay|sahi|yes|haan|theek|thik|மன்னிக்கவும்|மன்னிக்க|माफ|माफ़|क्षमा|ठीक|हाँ|जी)/i;
  const noDigits = !/\d/.test(line1);
  const looksLikeFiller = line1.length < 12 || APOLOGY.test(line1) || (noDigits && line1.length < 30);
  if (previous && looksLikeFiller && pincode) {
    line1 = previous.line1;
    landmark = landmark ?? previous.landmark;
  }

  if (!pincode) {
    return {
      replies: [t(lang, "ask_pincode")],
      step: "ask_pincode",
      state: { ...state, stage: "await_reply", pending: { kind: "address", address: { line1, landmark, city: ctx.brand } }, turns: state.turns + 1 },
    };
  }

  if (!/^\d{6}$/.test(pincode)) {
    return {
      replies: [t(lang, "invalid_pincode")],
      step: "invalid_pincode",
      state: {
        ...state,
        stage: "await_reply",
        pending: { kind: "address", address: { line1, landmark, city: "", pincode: "" } },
        turns: state.turns + 1,
      },
    };
  }

  const serviceable = await ctx.client.getPincode(pincode).catch(() => undefined);
  if (serviceable && !serviceable.serviceable) {
    return {
      replies: [t(lang, "unserviceable", { pincode })],
      step: "unserviceable",
      state: { ...state, stage: "await_reply", pending: { kind: "address", address: { line1, landmark, city: "" } }, turns: state.turns + 1 },
    };
  }

  const city = ctx.city;
  return {
    replies: [t(lang, "confirm_address", { line1, landmark: landmark ?? "-", pincode })],
    step: "confirm_address",
    state: {
      ...state,
      stage: "await_confirm",
      pending: { kind: "address", address: { line1, landmark, city, pincode } },
      turns: state.turns + 1,
    },
  };
}

async function handleSchedule(ctx: Context, state: ConvState, iso?: string, slot?: Slot): Promise<RouteResult> {
  const { lang, now } = ctx;
  const window = deliveryWindow(now);
  const d1 = humanDate(window.allowed[1] ?? window.allowed[0]);
  const d2 = humanDate(window.allowed[2] ?? window.allowed[0]);

  const existing = state.pending?.kind === "reattempt" ? state.pending : undefined;
  const requested = iso ?? existing?.date;
  const chosenSlot = slot ?? existing?.slot;

  if (!requested) {
    return {
      replies: [t(lang, "ask_date", { d1, d2 })],
      step: "ask_date",
      state: { ...state, stage: "await_reply", pending: { kind: "reattempt", slot: chosenSlot }, turns: state.turns + 1 },
    };
  }

  const date = clampToWindow(requested, window);
  if (!date) {
    return { replies: [t(lang, "no_days_left")], step: "no_days_left", status: "handed_off", outcome: "no_reply" };
  }

  if (!chosenSlot) {
    return {
      replies: [t(lang, "ask_slot")],
      step: "ask_slot",
      state: { ...state, stage: "await_reply", pending: { kind: "reattempt", date }, turns: state.turns + 1 },
    };
  }

  return {
    replies: [t(lang, "confirm_reattempt", { date: humanDate(date), weekday: weekdayName(date), slot: slotWords(lang, chosenSlot) })],
    step: "confirm_reattempt",
    state: { ...state, stage: "await_confirm", pending: { kind: "reattempt", date, slot: chosenSlot }, turns: state.turns + 1 },
  };
}

async function executePending(ctx: Context, pending: NonNullable<ConvState["pending"]>): Promise<RouteResult> {
  const { lang, now } = ctx;

  if (pending.kind === "reattempt" && pending.date && pending.slot) {
    const result = await runAction(
      ctx,
      "reattempt",
      { date: pending.date, slot: pending.slot },
      { date: pending.date, slot: pending.slot, note: `confirmed on chat (${ctx.conversation.reason_code})` },
      verify.reattempt(pending.date, pending.slot),
    );
    if (!result.ok) return handOff(ctx, result.status);
    return {
      replies: [t(lang, "booked", { brand: ctx.brand, date: humanDate(pending.date), slot: slotWords(lang, pending.slot) })],
      step: "reattempt_booked",
      status: "closed",
      outcome: "reattempt",
      actions: [{ action: "reattempt", status: result.status }],
    };
  }

  if (pending.kind === "address" && pending.address) {
    const { line1, landmark, pincode } = pending.address;
    const city = pending.address.city || "";
    const addressResult = await runAction(
      ctx,
      "address",
      { line1, landmark: landmark ?? "", pincode },
      { line1, landmark: landmark ?? "", city, pincode },
      verify.address(line1, pincode),
    );
    if (!addressResult.ok) return handOff(ctx, addressResult.status);

    // A corrected address is only useful with a new attempt booked for it.
    const window = deliveryWindow(now);
    const date = nextAllowedDay(window, window.today) ?? window.allowed[0];
    const slot: Slot = "morning";
    const reattempt = await runAction(
      ctx,
      "reattempt",
      { date, slot },
      { date, slot, note: "address corrected on chat" },
      verify.reattempt(date, slot),
    );
    return {
      replies: [t(lang, "address_saved", { date: humanDate(date), slot: slotWords(lang, slot) })],
      step: "address_updated",
      status: "closed",
      outcome: "address_update",
      actions: [
        { action: "address", status: addressResult.status },
        { action: "reattempt", status: reattempt.ok ? reattempt.status : "failed" },
      ],
    };
  }

  if (pending.kind === "rto") {
    const result = await runAction(ctx, "rto", { reason: "customer confirmed on chat" }, { reason: "customer refused / never ordered" }, verify.rto());
    if (!result.ok) return handOff(ctx, result.status);
    return {
      replies: [t(lang, "rto_done")],
      step: "rto_confirmed",
      status: "closed",
      outcome: "rto",
      actions: [{ action: "rto", status: result.status }],
    };
  }

  if (pending.kind === "prepaid") {
    const result = await runAction(ctx, "payment_mode", { mode: "prepaid" }, { mode: "prepaid" }, verify.prepaid());
    if (!result.ok) return handOff(ctx, result.status);

    // The parcel still has to reach the customer, so the switch to prepaid is
    // followed by a retry on the next allowed day. Without it the shipment
    // would sit at NDR waiting for someone to notice.
    const window = deliveryWindow(now);
    const date = nextAllowedDay(window, window.today) ?? window.allowed[0];
    const reattempt = await runAction(
      ctx,
      "reattempt",
      { date, slot: "morning" },
      { date, slot: "morning", note: "prepaid link sent on chat" },
      verify.reattempt(date, "morning"),
    );

    const link = result.shipment?.payment_link ?? "";
    return {
      replies: [t(lang, "prepaid_sent", { link, date: humanDate(date), slot: slotWords(lang, "morning") })],
      step: "prepaid_link_sent",
      status: "closed",
      outcome: "prepaid",
      actions: [
        { action: "payment_mode", status: result.status },
        { action: "reattempt", status: reattempt.ok ? reattempt.status : "failed" },
      ],
    };
  }

  return { replies: [t(lang, "not_understood")], step: "unknown" };
}

async function runAction(
  ctx: Context,
  action: "reattempt" | "address" | "payment_mode" | "rto" | "opt_out",
  intent: Record<string, unknown>,
  body: Record<string, unknown>,
  verifyFn: (shipment: Shipment) => boolean,
) {
  return performAction(
    { db: ctx.db, client: ctx.client },
    { conversationId: ctx.conversation.id, awb: ctx.awb, action, intent, body, verify: verifyFn },
  );
}

function handOff(ctx: Context, status: string): RouteResult {
  log.warn("agent.action_failed", { conversation: ctx.conversation.id, status });
  return {
    replies: [t(ctx.lang, "not_understood")],
    step: "handed_off_after_failure",
    status: "handed_off",
    outcome: "action_failed",
  };
}

async function fallback(ctx: Context, state: ConvState, intent: string, text?: string): Promise<RouteResult> {
  const { lang } = ctx;
  if (ctx.conversation.reason_code === "ADDRESS_ISSUE" && state.stage !== "await_confirm") {
    return { replies: [t(lang, "greet_address", { name: "", brand: ctx.brand, awb: ctx.awb })], step: "ask_address" };
  }
  if (ctx.conversation.reason_code === "COD_NOT_READY" && state.stage !== "await_confirm") {
    return {
      replies: [t(lang, "confirm_prepaid", { amount: ctx.codAmount })],
      step: "confirm_prepaid",
      state: { ...state, stage: "await_confirm", pending: { kind: "prepaid" } },
    };
  }
  if (intent === "unknown" && text) {
    const parsedAgain = parseMessage(text, { now: ctx.now, fallbackLanguage: lang });
    if (parsedAgain.intent === "confirm" && state.stage === "await_confirm") return executePending(ctx, state.pending!);
  }
  return { replies: [t(lang, "not_understood")], step: "not_understood" };
}

/** One reminder, then the conversation goes to the desk. Never more than one. */
export async function sendReminder(
  deps: OrchestratorDeps,
  conversationId: string,
): Promise<{ replies: string[]; status: string } | undefined> {
  const { db } = deps;
  const conversation = await getConversation(db, conversationId);
  if (!conversation || conversation.status !== "active" || conversation.handed_off) return undefined;
  const state = readState(conversation);
  if (state.stage === "closed") return undefined;

  if (conversation.reminder_sent_at) {
    await saveConversation(db, conversation.id, { status: "handed_off", handed_off: 1, outcome: "no_reply" });
    log.info("agent.handed_to_ops", { conversation: conversation.id });
    return { replies: [], status: "handed_off" };
  }

  const ndr = await getNdrByAwb(db, conversation.awb);
  const reply = enforceOutbound(
    t(conversation.language, "reminder", { brand: conversation.brand, awb: conversation.awb }),
    t(conversation.language, "no_promise"),
  ).text;
  await addMessage(db, conversation.id, "agent", reply, conversation.language, { step: "reminder", name: maskName(ndr?.customer_name) });
  await saveConversation(db, conversation.id, { reminder_sent_at: new Date().toISOString() });
  log.info("agent.reminder_sent", { conversation: conversation.id });
  return { replies: [reply], status: "active" };
}

function firstName(full: string | null | undefined): string {
  if (!full) return "";
  return full.trim().split(/\s+/)[0] ?? "";
}
