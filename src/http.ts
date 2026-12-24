import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

export interface Request {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: unknown;
}

export interface Response {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Set for a static file response. */
  file?: { path: string; contentType: string };
}

export type Handler = (req: Request, params: Record<string, string>) => Promise<Response> | Response;

export interface Route {
  method: string;
  pattern: string;
  handler: Handler;
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return { status, body, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } };
}

export function error(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}

/** Minimal router: exact segments plus `:param` captures. */
export function matchRoute(routes: Route[], method: string, path: string): { route: Route; params: Record<string, string> } | undefined {
  for (const route of routes) {
    if (route.method !== method && route.method !== "*") continue;
    const routeParts = route.pattern.split("/").filter(Boolean);
    const pathParts = path.split("/").filter(Boolean);
    if (routeParts.length !== pathParts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < routeParts.length; i++) {
      const part = routeParts[i];
      if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(pathParts[i]);
      else if (part !== pathParts[i]) { ok = false; break; }
    }
    if (ok) return { route, params };
  }
  return undefined;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Static files from /public, with path traversal blocked. */
export async function serveStatic(pathname: string): Promise<Response | undefined> {
  const clean = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const candidate = clean === "/" || clean === "" ? "/index.html" : clean;
  const full = join(process.cwd(), "public", candidate);
  if (!full.startsWith(join(process.cwd(), "public"))) return undefined;
  try {
    const data = await readFile(full);
    return {
      status: 200,
      headers: { "Content-Type": CONTENT_TYPES[extname(full)] ?? "application/octet-stream", "Cache-Control": "no-cache" },
      body: data,
    };
  } catch {
    return undefined;
  }
}
