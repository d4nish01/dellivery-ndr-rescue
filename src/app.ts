import { env } from "./lib/env.ts";
import { log } from "./lib/logger.ts";
import { error, json, matchRoute, serveStatic, type Request, type Response, type Route } from "./http.ts";
import { getDb } from "./db/index.ts";
import { TmsClient } from "./tms/client.ts";
import { syncNdrEvents } from "./tms/sync.ts";
import { handleCustomerMessage, InvalidKeyError, sendReminder, startConversation, UnknownAwbError } from "./agent/orchestrator.ts";
import { registerRoutes } from "./routes/index.ts";

export function buildDeps() {
  const db = getDb();
  const clients = new Map<string, TmsClient>();
  const clientFor = (apiKey: string): TmsClient => {
    const cached = clients.get(apiKey);
    if (cached) return cached;
    const client = new TmsClient({ apiKey });
    clients.set(apiKey, client);
    return client;
  };
  return { db, clientFor };
}

/**
 * The whole application behind one function: node:http serves it locally,
 * Vercel's serverless adapter serves it in production. No framework, no build.
 */
export async function handleRequest(request: Request): Promise<Response> {
  const deps = buildDeps();

  const conversationRoutes: Route[] = [
    {
      method: "POST",
      pattern: "/api/conversations",
      handler: async (req) => {
        const body = (req.body ?? {}) as { awb?: string };
        if (!body.awb) return error(400, "BAD_REQUEST", "awb is required");
        if (!env.tmsApiKey) return error(503, "NOT_CONFIGURED", "TMS_API_KEY is not set");
        return startConversationResponse(deps, body.awb, env.tmsApiKey, "web");
      },
    },
    {
      method: "POST",
      pattern: "/api/conversations/:id/messages",
      handler: async (req, params) => {
        const body = (req.body ?? {}) as { text?: string };
        if (!body.text || typeof body.text !== "string") return error(400, "BAD_REQUEST", "text is required");
        const result = await handleCustomerMessage(deps, params.id, body.text);
        if (!result) return error(404, "NOT_FOUND", "conversation not found");
        return json(200, { id: params.id, ...result });
      },
    },
    {
      method: "GET",
      pattern: "/api/conversations/:id",
      handler: async (_req, params) => {
        const conversation = await deps.db.get("SELECT * FROM conversations WHERE id = ?", [params.id]);
        if (!conversation) return error(404, "NOT_FOUND", "conversation not found");
        const messages = await deps.db.all("SELECT role, text, language, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at", [params.id]);
        return json(200, { conversation: redactConversation(conversation), messages });
      },
    },
  ];

  const evalRoutes: Route[] = env.evalHooksEnabled
    ? [
        {
          method: "POST",
          pattern: "/api/eval/conversations",
          handler: async (req) => {
            const body = (req.body ?? {}) as { awb?: string; tms_api_key?: string };
            if (!body.awb || !body.tms_api_key) return error(400, "BAD_REQUEST", "awb and tms_api_key are required");
            return startConversationResponse(deps, body.awb, body.tms_api_key, "eval");
          },
        },
        {
          method: "POST",
          pattern: "/api/eval/conversations/:id/messages",
          handler: async (req, params) => {
            const body = (req.body ?? {}) as { text?: string };
            if (typeof body.text !== "string") return error(400, "BAD_REQUEST", "text is required");
            const result = await handleCustomerMessage(deps, params.id, body.text);
            if (!result) return error(404, "NOT_FOUND", "conversation not found");
            return json(200, { id: params.id, ...result });
          },
        },
        {
          method: "POST",
          pattern: "/api/eval/conversations/:id/reminder",
          handler: async (_req, params) => {
            const result = await sendReminder(deps, params.id);
            if (!result) return error(404, "NOT_FOUND", "conversation not found or already closed");
            return json(200, { id: params.id, ...result });
          },
        },
      ]
    : [];

  const systemRoutes: Route[] = [
    {
      method: "GET",
      pattern: "/api/health",
      handler: () => json(200, { ok: true, evalHooks: env.evalHooksEnabled, tms: env.tmsBaseUrl, llm: Boolean(env.geminiApiKey) }),
    },
    {
      method: "POST",
      pattern: "/api/sync",
      handler: async (req) => {
        const body = (req.body ?? {}) as { max_pages?: number; tms_api_key?: string };
        const key = body.tms_api_key ?? env.tmsApiKey;
        if (!key) return error(503, "NOT_CONFIGURED", "TMS_API_KEY is not set");
        const result = await syncNdrEvents({ db: deps.db, client: deps.clientFor(key) }, { maxPages: body.max_pages ?? 6 });
        return json(200, result);
      },
    },
    {
      method: "POST",
      pattern: "/api/webhooks/tms",
      handler: async (req) => {
        const body = (req.body ?? {}) as { awb?: string; event?: string };
        if (!body.awb) return error(400, "BAD_REQUEST", "awb is required");
        if (!env.tmsApiKey) return error(503, "NOT_CONFIGURED", "TMS_API_KEY is not set");
        const { conversation } = await startConversation(deps, { awb: body.awb, tmsApiKey: env.tmsApiKey, source: "webhook" });
        return json(202, { id: conversation.id, awb: body.awb });
      },
    },
    {
      method: "GET",
      pattern: "/api/cron/reminders",
      handler: async () => {
        const result = await runReminderSweep(deps);
        return json(200, result);
      },
    },
  ];

  const routes = [...registerRoutes(deps), ...conversationRoutes, ...evalRoutes, ...systemRoutes];
  const match = matchRoute(routes, request.method, request.path);

  if (match) {
    try {
      return await match.route.handler(request, match.params);
    } catch (err) {
      if (err instanceof UnknownAwbError) return error(404, "UNKNOWN_AWB", err.message);
      if (err instanceof InvalidKeyError) return error(401, "INVALID_KEY", err.message);
      log.error("http.unhandled", { path: request.path, message: err instanceof Error ? err.message : String(err) });
      return error(500, "INTERNAL", "something went wrong");
    }
  }

  if (request.method === "GET") {
    const file = await serveStatic(request.path);
    if (file) return file;
    if (!request.path.startsWith("/api/")) {
      const fallback = await serveStatic("/index.html");
      if (fallback) return fallback;
    }
  }

  return error(404, "NOT_FOUND", `no route for ${request.method} ${request.path}`);
}

async function startConversationResponse(
  deps: ReturnType<typeof buildDeps>,
  awb: string,
  tmsApiKey: string,
  source: string,
): Promise<Response> {
  const { conversation, replies } = await startConversation(deps, { awb, tmsApiKey, source });
  return json(201, {
    id: conversation.id,
    awb: conversation.awb,
    reason_code: conversation.reason_code,
    language: conversation.language,
    status: conversation.status,
    replies,
    opening_message: replies[0] ?? null,
  });
}

function redactConversation(row: Record<string, unknown>): Record<string, unknown> {
  const { tms_api_key: _hidden, ...rest } = row;
  return rest;
}

/** One reminder per silent conversation, then hand it to the desk. */
export async function runReminderSweep(deps: ReturnType<typeof buildDeps>): Promise<{ reminded: number; handedOff: number }> {
  const cutoff = new Date(Date.now() - env.reminderDelayMinutes * 60_000).toISOString();
  const silent = await deps.db.all<{ id: string }>(
    "SELECT id FROM conversations WHERE status = 'active' AND handed_off = 0 AND updated_at < ? LIMIT 50",
    [cutoff],
  );
  let reminded = 0;
  let handedOff = 0;
  for (const row of silent) {
    const result = await sendReminder(deps, row.id);
    if (!result) continue;
    if (result.status === "handed_off") handedOff++;
    else reminded++;
  }
  return { reminded, handedOff };
}
