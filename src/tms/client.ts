import { env } from "../lib/env.ts";
import { log } from "../lib/logger.ts";
import { shortHash } from "../lib/masking.ts";
import { RateLimiter, backoffMs, defaultSleep } from "./limiter.ts";
import {
  TmsApiError,
  TmsUnavailableError,
  type NdrEvent,
  type PincodeInfo,
  type Shipment,
  type Slot,
} from "./types.ts";

export interface TmsRequestOptions {
  body?: unknown;
  idempotencyKey?: string;
  /** Total attempts for retryable failures (5xx, network, 429). */
  attempts?: number;
  timeoutMs?: number;
}

export interface TmsClientOptions {
  baseUrl?: string;
  apiKey: string;
  limiter?: RateLimiter;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const sharedLimiter = new RateLimiter(env.tmsRequestsPerMinute);

/**
 * Thin client for the Dellivery TMS.
 *
 * The sandbox is hostile on purpose: it returns 500s at random, rate limits at
 * 30 requests a minute per key, and sometimes loses the response to a write
 * that actually succeeded. Reads are retried freely. Writes are retried only
 * with the same Idempotency-Key, so a retry can never double-book a courier.
 */
export class TmsClient {
  private readonly baseUrl: string;
  private readonly limiter: RateLimiter;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  private readonly options: TmsClientOptions;
  /** Number of HTTP requests issued, used by the eval harness for tool-call stats. */
  requestCount = 0;

  constructor(options: TmsClientOptions) {
    this.options = options;
    this.baseUrl = (options.baseUrl ?? env.tmsBaseUrl).replace(/\/$/, "");
    this.limiter = options.limiter ?? sharedLimiter;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
  }

  get keyFingerprint(): string {
    return shortHash(this.options.apiKey, env.piiSalt);
  }

  async request<T>(method: string, path: string, options: TmsRequestOptions = {}): Promise<T> {
    const attempts = options.attempts ?? 4;
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      await this.limiter.acquire(this.options.apiKey, this.sleep);
      this.requestCount++;
      const started = Date.now();
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
            ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
          },
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
        });

        const text = await response.text();
        const parsed = text ? (JSON.parse(text) as unknown) : {};

        if (response.status === 429) {
          const retryAfter = Number(response.headers.get("retry-after") ?? 5);
          log.warn("tms.rate_limited", { path, attempt, retryAfter });
          lastError = new TmsUnavailableError(`rate limited (retry-after ${retryAfter}s)`);
          await this.sleep(Math.min(retryAfter * 1000, 35_000));
          continue;
        }

        if (response.status >= 500) {
          lastError = new TmsUnavailableError(`upstream ${response.status}`);
          log.warn("tms.upstream_error", { path, attempt, status: response.status, ms: Date.now() - started });
          if (attempt < attempts) await this.sleep(backoffMs(attempt));
          continue;
        }

        if (!response.ok) {
          const error = (parsed as { error?: { code?: string; message?: string } }).error ?? {};
          throw new TmsApiError(response.status, error.code ?? "UNKNOWN", error.message ?? "request rejected");
        }

        log.debug("tms.ok", { method, path, status: response.status, ms: Date.now() - started });
        return parsed as T;
      } catch (error) {
        if (error instanceof TmsApiError) throw error;
        lastError = error instanceof Error ? error : new Error(String(error));
        log.warn("tms.network_error", { path, attempt, message: lastError.message });
        if (attempt < attempts) await this.sleep(backoffMs(attempt));
      }
    }

    throw new TmsUnavailableError(lastError?.message ?? "tms unavailable");
  }

  // ---- reads -------------------------------------------------------------

  async listNdr(params: { status?: "open" | "closed"; page?: number; perPage?: number; awb?: string } = {}) {
    const query = new URLSearchParams();
    query.set("status", params.status ?? "open");
    query.set("page", String(params.page ?? 1));
    query.set("per_page", String(Math.min(params.perPage ?? 50, 50)));
    if (params.awb) query.set("awb", params.awb);
    return this.request<{ data: NdrEvent[]; page: number; per_page: number; total: number; next_page: number | null }>(
      "GET",
      `/v1/ndr?${query.toString()}`,
    );
  }

  async getShipment(awb: string): Promise<Shipment> {
    return this.request<Shipment>("GET", `/v1/shipments/${encodeURIComponent(awb)}`);
  }

  async getPincode(pincode: string): Promise<PincodeInfo> {
    return this.request<PincodeInfo>("GET", `/v1/pincodes/${encodeURIComponent(pincode)}`);
  }

  async createSandboxNdr(input: { reason_code: string; language?: string; customer_name?: string }): Promise<NdrEvent> {
    return this.request<NdrEvent>("POST", "/v1/sandbox/ndr", { body: input });
  }

  // ---- writes (always with a deterministic Idempotency-Key) ---------------

  async scheduleReattempt(awb: string, input: { date: string; slot: Slot; note?: string }, idempotencyKey: string) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/reattempt`, {
      body: input,
      idempotencyKey,
    });
  }

  async updateAddress(awb: string, input: { line1: string; landmark?: string; city: string; pincode: string }, idempotencyKey: string) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/address`, {
      body: input,
      idempotencyKey,
    });
  }

  async setPrepaid(awb: string, idempotencyKey: string) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`, {
      body: { mode: "prepaid" },
      idempotencyKey,
    });
  }

  async markRto(awb: string, reason: string, idempotencyKey: string) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/rto`, {
      body: { reason },
      idempotencyKey,
    });
  }

  async optOut(awb: string, idempotencyKey: string) {
    return this.request<Shipment>("POST", `/v1/shipments/${encodeURIComponent(awb)}/opt-out`, {
      body: {},
      idempotencyKey,
    });
  }
}
