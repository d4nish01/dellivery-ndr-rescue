import { handleRequest } from "../src/app.ts";

/**
 * Vercel adapter: the same handler the local server uses, with the body
 * already parsed by the platform when Content-Type is JSON.
 */
export default async function handler(req: any, res: any): Promise<void> {
  const url = new URL(req.url ?? "/", `https://${req.headers.host ?? "localhost"}`);
  const response = await handleRequest({
    method: req.method ?? "GET",
    path: url.pathname,
    query: url.searchParams,
    headers: req.headers ?? {},
    body: req.body,
  });
  res.statusCode = response.status;
  for (const [key, value] of Object.entries(response.headers ?? {})) res.setHeader(key, value);
  if (Buffer.isBuffer(response.body)) res.end(response.body);
  else res.end(response.body === undefined ? "" : JSON.stringify(response.body));
}
