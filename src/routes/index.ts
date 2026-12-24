import { env } from "../lib/env.ts";
import { log } from "../lib/logger.ts";
import { error, json, type Route } from "../http.ts";
import { addMessage, getConversation, listMessages, saveConversation } from "../agent/store.ts";

interface Deps {
  db: ReturnType<typeof import("../db/index.ts").getDb>;
  clientFor: (apiKey: string) => import("../tms/client.ts").TmsClient;
}

/** Rescued = the customer agreed to something that keeps the parcel moving. */
const RESCUED_OUTCOMES = ["reattempt", "address_update", "prepaid"];

export function registerRoutes(deps: Deps): Route[] {
  return [
    {
      method: "GET",
      pattern: "/api/ops/ndr",
      handler: async (req) => {
        const filters: string[] = [];
        const params: unknown[] = [];
        const reason = req.query.get("reason");
        const city = req.query.get("city");
        const language = req.query.get("language");
        const status = req.query.get("status");
        const search = req.query.get("q");

        if (reason) { filters.push("n.reason_code = ?"); params.push(reason); }
        if (city) { filters.push("n.city = ?"); params.push(city); }
        if (language) { filters.push("n.language = ?"); params.push(language); }
        if (search) { filters.push("(n.awb LIKE ? OR n.brand LIKE ?)"); params.push(`%${search}%`, `%${search}%`); }
        if (status === "contacted") filters.push("c.id IS NOT NULL");
        if (status === "untouched") filters.push("c.id IS NULL");

        const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        const rows = await deps.db.all(
          `SELECT n.awb, n.brand, n.reason_code, n.city, n.cod_amount, n.language, n.courier_remark, n.attempt_no,
                  c.id AS conversation_id, c.status AS conversation_status, c.outcome, c.handed_off, c.updated_at
           FROM ndr_events n
           LEFT JOIN conversations c ON c.id = (
             SELECT id FROM conversations WHERE awb = n.awb ORDER BY created_at DESC LIMIT 1
           )
           ${where}
           ORDER BY n.attempted_at DESC
           LIMIT 200`,
          params,
        );
        return json(200, { count: rows.length, rows });
      },
    },
    {
      method: "GET",
      pattern: "/api/ops/conversations",
      handler: async (req) => {
        const filters: string[] = [];
        const params: unknown[] = [];
        const status = req.query.get("status");
        const outcome = req.query.get("outcome");
        const reason = req.query.get("reason");
        if (status) { filters.push("status = ?"); params.push(status); }
        if (outcome) { filters.push("outcome = ?"); params.push(outcome); }
        if (reason) { filters.push("reason_code = ?"); params.push(reason); }
        const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
        const rows = await deps.db.all(
          `SELECT id, awb, brand, reason_code, language, status, outcome, handed_off, customer_turns, created_at, updated_at
           FROM conversations ${where} ORDER BY updated_at DESC LIMIT 100`,
          params,
        );
        return json(200, { count: rows.length, rows });
      },
    },
    {
      method: "GET",
      pattern: "/api/ops/conversations/:id",
      handler: async (_req, params) => {
        const conversation = await getConversation(deps.db, params.id);
        if (!conversation) return error(404, "NOT_FOUND", "conversation not found");
        const messages = await listMessages(deps.db, params.id);
        const actions = await deps.db.all(
          "SELECT action, status, http_status, attempts, idempotency_key, created_at, updated_at FROM tms_actions WHERE conversation_id = ? ORDER BY created_at",
          [params.id],
        );
        let timeline: unknown = null;
        try {
          const shipment = await deps.clientFor(conversation.tms_api_key).getShipment(conversation.awb);
          timeline = { status: shipment.status, next_attempt: shipment.next_attempt, payment_mode: shipment.payment_mode, opted_out: shipment.opted_out, address: shipment.address, events: shipment.timeline };
        } catch {
          timeline = null; // the console must still render when the TMS is down
        }
        const { tms_api_key: _hidden, ...safe } = conversation;
        return json(200, { conversation: safe, messages, actions, timeline });
      },
    },
    {
      method: "POST",
      pattern: "/api/ops/conversations/:id/takeover",
      handler: async (req, params) => {
        const body = (req.body ?? {}) as { on?: boolean };
        const conversation = await getConversation(deps.db, params.id);
        if (!conversation) return error(404, "NOT_FOUND", "conversation not found");
        const on = body.on !== false;
        await saveConversation(deps.db, params.id, {
          status: on ? "handed_off" : "active",
          handed_off: on ? 1 : 0,
          ...(on ? { outcome: "handed_off" } : {}),
        });
        await addMessage(deps.db, params.id, "system", on ? "Ops took over the conversation" : "Ops returned the conversation to the agent");
        log.info("ops.takeover", { conversation: params.id, on });
        return json(200, { id: params.id, handed_off: on });
      },
    },
    {
      method: "POST",
      pattern: "/api/ops/conversations/:id/messages",
      handler: async (req, params) => {
        const body = (req.body ?? {}) as { text?: string };
        if (!body.text) return error(400, "BAD_REQUEST", "text is required");
        const conversation = await getConversation(deps.db, params.id);
        if (!conversation) return error(404, "NOT_FOUND", "conversation not found");
        await addMessage(deps.db, params.id, "ops", body.text, conversation.language, { by: "ops" });
        return json(201, { id: params.id, role: "ops", text: body.text });
      },
    },
    {
      method: "POST",
      pattern: "/api/ops/conversations/:id/close",
      handler: async (_req, params) => {
        const conversation = await getConversation(deps.db, params.id);
        if (!conversation) return error(404, "NOT_FOUND", "conversation not found");
        await saveConversation(deps.db, params.id, { status: "closed" });
        await addMessage(deps.db, params.id, "system", "Conversation closed by ops");
        return json(200, { id: params.id, status: "closed" });
      },
    },
    {
      method: "GET",
      pattern: "/api/ops/metrics",
      handler: async () => json(200, await metrics(deps)),
    },
  ];
}

async function metrics(deps: Deps) {
  const [totals] = await deps.db.all<{ total: number }>("SELECT COUNT(*) AS total FROM ndr_events");
  const byOutcome = await deps.db.all<{ outcome: string | null; count: number }>(
    "SELECT outcome, COUNT(*) AS count FROM conversations GROUP BY outcome",
  );
  const [conversations] = await deps.db.all<{ count: number }>("SELECT COUNT(*) AS count FROM conversations");
  const [contacted] = await deps.db.all<{ count: number }>("SELECT COUNT(DISTINCT awb) AS count FROM conversations");
  const [actions] = await deps.db.all<{ count: number }>("SELECT COUNT(*) AS count FROM tms_actions");
  const [failed] = await deps.db.all<{ count: number }>("SELECT COUNT(*) AS count FROM tms_actions WHERE status = 'failed'");
  const [reconciled] = await deps.db.all<{ count: number }>("SELECT COUNT(*) AS count FROM tms_actions WHERE status = 'reconciled'");

  const counts: Record<string, number> = {};
  for (const row of byOutcome) counts[row.outcome ?? "open"] = Number(row.count);
  const rescued = RESCUED_OUTCOMES.reduce((sum, key) => sum + (counts[key] ?? 0), 0);

  // Finance asked for cost per rescued shipment, so the number has to be real.
  // Model usage is recorded per conversation; the rate is the blended Gemini
  // 2.5 Flash price at about Rs 88 to the dollar (input Rs 26/M, output
  // Rs 220/M, blended Rs 80/M tokens). With the model off the cost is zero by
  // construction, and the console says that rather than implying a cheap agent.
  const usage = await deps.db.all<{ tokens: number | null; calls: number | null }>(
    "SELECT SUM(llm_tokens) AS tokens, SUM(llm_calls) AS calls FROM conversations",
  );
  const llmTokens = Number(usage[0]?.tokens ?? 0);
  const llmCalls = Number(usage[0]?.calls ?? 0);
  const rateInrPer1kTokens = 0.08;
  const estimatedCostInr = Number(((llmTokens / 1000) * rateInrPer1kTokens).toFixed(2));
  const costPerRescueInr = rescued > 0 ? Number((estimatedCostInr / rescued).toFixed(2)) : 0;
  const contactedCount = Number(contacted?.count ?? 0);

  return {
    ndrTotal: Number(totals?.total ?? 0),
    conversations: Number(conversations?.count ?? 0),
    ndrContacted: contactedCount,
    outcomes: counts,
    rescued,
    rescuedOfContacted: `${rescued} of ${contactedCount} contacted`,
    // A rate from a handful of conversations is noise, so a percentage is only
    // reported once the sample can carry one.
    rescueRate: contactedCount >= 10 ? Number((rescued / contactedCount).toFixed(3)) : null,
    rescueRateSample: contactedCount,
    tmsActions: Number(actions?.count ?? 0),
    tmsFailed: Number(failed?.count ?? 0),
    tmsReconciled: Number(reconciled?.count ?? 0),
    llmCalls,
    llmTokens,
    costBasis: llmCalls > 0 ? `model phrasing, ${llmCalls} calls, ${llmTokens} tokens` : "deterministic engine, no model calls",
    estimatedCostInr,
    costPerRescueInr,
    rtoAvoidedValueInr: rescued * 175,
  };
}
