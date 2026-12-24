import { createServer } from "node:http";
import { handleRequest } from "./app.ts";
import { log } from "./lib/logger.ts";
import { env } from "./lib/env.ts";

const port = Number(process.env.PORT ?? 3000);

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");

  let body: unknown = undefined;
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { code: "BAD_JSON", message: "invalid JSON body" } }));
      return;
    }
  }

  const response = await handleRequest({
    method: req.method ?? "GET",
    path: url.pathname,
    query: url.searchParams,
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
    body,
  });

  const headers: Record<string, string> = { ...(response.headers ?? {}) };
  if (Buffer.isBuffer(response.body)) {
    res.writeHead(response.status, headers).end(response.body);
    return;
  }
  res.writeHead(response.status, headers).end(response.body === undefined ? "" : JSON.stringify(response.body));
});

server.listen(port, () => {
  log.info("server.started", { port, tms: env.tmsBaseUrl, evalHooks: env.evalHooksEnabled, storage: env.databaseUrl ? "postgres" : "sqlite" });
});
