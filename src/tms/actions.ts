import { randomUUID } from "node:crypto";
import type { Db } from "../db/index.ts";
import { log } from "../lib/logger.ts";
import type { TmsClient } from "./client.ts";
import { deriveIdempotencyKey, type ActionName } from "./idempotency.ts";
import { TmsApiError, TmsUnavailableError, type Shipment } from "./types.ts";

export interface ActionRequest {
  conversationId?: string | null;
  awb: string;
  action: ActionName;
  /** The decision behind the write. Part of the idempotency key. */
  intent: Record<string, unknown>;
  body: Record<string, unknown>;
  /** A write counts as landed when this returns true for the live shipment. */
  verify: (shipment: Shipment) => boolean;
}

export type ActionResult =
  | { ok: true; status: "succeeded" | "reconciled" | "replayed"; shipment?: Shipment; key: string }
  | { ok: false; status: "rejected" | "failed"; code: string; message: string; key: string };

interface ActionRow {
  id: string;
  status: string;
  response: string | null;
  attempts: number;
}

/**
 * Write to the TMS exactly once.
 *
 * 1. A deterministic key is derived from (shipment, action, intent).
 * 2. If we already recorded this key as landed, the write is not repeated.
 * 3. If the call fails in a way that may have landed anyway (5xx, timeout),
 *    the shipment is read back and checked against the expected state before
 *    any retry. This is the reconciliation step the kick-off call asked for:
 *    "a vendor retried a reschedule and the courier got the shipment twice".
 * 4. Only if the state is absent is the same key sent again.
 */
export async function performAction(
  deps: { db: Db; client: TmsClient },
  request: ActionRequest,
): Promise<ActionResult> {
  const { db, client } = deps;
  const key = deriveIdempotencyKey(request.awb, request.action, request.intent);
  const now = () => new Date().toISOString();

  const existing = await db.get<ActionRow>(
    "SELECT id, status, response, attempts FROM tms_actions WHERE idempotency_key = ?",
    [key],
  );

  if (existing && (existing.status === "succeeded" || existing.status === "reconciled")) {
    log.info("tms.action_replayed", { awb: request.awb, action: request.action, key });
    return { ok: true, status: "replayed", key };
  }

  const id = existing?.id ?? randomUUID();
  if (!existing) {
    await db.run(
      `INSERT INTO tms_actions (id, conversation_id, awb, action, idempotency_key, request, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      [id, request.conversationId ?? null, request.awb, request.action, key, JSON.stringify(request.body), now(), now()],
    );
  }

  const mark = async (status: string, httpStatus: number | null, response: unknown, error?: string) => {
    await db.run(
      "UPDATE tms_actions SET status = ?, http_status = ?, response = ?, error = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
      [status, httpStatus, response === undefined ? null : JSON.stringify(response), error ?? null, now(), id],
    );
  };

  try {
    const shipment = await send(client, request, key);
    await mark("succeeded", 200, shipment);
    return { ok: true, status: "succeeded", shipment, key };
  } catch (error) {
    if (error instanceof TmsApiError) {
      // The TMS rejected the request outright: nothing landed, nothing to reconcile.
      await mark("failed", error.status, { code: error.code, message: error.message }, error.message);
      log.warn("tms.action_rejected", { awb: request.awb, action: request.action, code: error.code });
      return { ok: false, status: "rejected", code: error.code, message: error.message, key };
    }

    const message = error instanceof TmsUnavailableError ? error.message : String(error);
    log.warn("tms.action_uncertain", { awb: request.awb, action: request.action, message });
    await mark("pending", null, { uncertain: message }, message);

    const landed = await reconcile(client, request);
    if (landed) {
      await mark("reconciled", 200, landed);
      log.info("tms.action_reconciled", { awb: request.awb, action: request.action, key });
      return { ok: true, status: "reconciled", shipment: landed, key };
    }

    // Not on the shipment: safe to send again, with the same key.
    try {
      const shipment = await send(client, request, key);
      await mark("succeeded", 200, shipment);
      return { ok: true, status: "succeeded", shipment, key };
    } catch (retryError) {
      const finalMessage = retryError instanceof Error ? retryError.message : String(retryError);
      await mark("failed", null, { message: finalMessage }, finalMessage);
      return { ok: false, status: "failed", code: "TMS_UNAVAILABLE", message: finalMessage, key };
    }
  }
}

function send(client: TmsClient, request: ActionRequest, key: string): Promise<Shipment> {
  switch (request.action) {
    case "reattempt":
      return client.scheduleReattempt(
        request.awb,
        { date: String(request.body.date), slot: request.body.slot as never, note: request.body.note as string | undefined },
        key,
      );
    case "address":
      return client.updateAddress(
        request.awb,
        {
          line1: String(request.body.line1),
          landmark: request.body.landmark as string | undefined,
          city: String(request.body.city),
          pincode: String(request.body.pincode),
        },
        key,
      );
    case "payment_mode":
      return client.setPrepaid(request.awb, key);
    case "rto":
      return client.markRto(request.awb, String(request.body.reason ?? "customer refused"), key);
    case "opt_out":
      return client.optOut(request.awb, key);
  }
}

/** Read the shipment back and decide whether the write landed despite the error. */
async function reconcile(client: TmsClient, request: ActionRequest): Promise<Shipment | undefined> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const shipment = await client.getShipment(request.awb);
      return request.verify(shipment) ? shipment : undefined;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  }
  return undefined;
}
