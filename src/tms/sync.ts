import type { Db } from "../db/index.ts";
import { log } from "../lib/logger.ts";
import type { TmsClient } from "./client.ts";
import type { NdrEvent } from "./types.ts";

const CURSOR_KEY = "ndr_sync_page";

export interface SyncResult {
  pages: number;
  events: number;
  finished: boolean;
}

/**
 * Pull the open NDR feed into our own table.
 *
 * The kick-off call was explicit: the webhook drops events, so polling is the
 * primary feed. Pages are 50 at a time and there are 2,000 events, so a full
 * sync is 40 requests - well over the per-minute budget - which is why the
 * cursor is persisted and a sync run stops at a page budget instead of trying
 * to finish in one serverless invocation.
 */
export async function syncNdrEvents(
  deps: { db: Db; client: TmsClient },
  options: { maxPages?: number } = {},
): Promise<SyncResult> {
  const { db, client } = deps;
  const maxPages = options.maxPages ?? 10;

  const cursorRow = await db.get<{ value: string }>("SELECT value FROM sync_state WHERE key = ?", [CURSOR_KEY]);
  let page = cursorRow ? Number(cursorRow.value) || 1 : 1;
  let events = 0;
  let pages = 0;

  for (; pages < maxPages; pages++) {
    const response = await client.listNdr({ status: "open", page, perPage: 50 });
    for (const event of response.data) await upsertNdrEvent(db, event);
    events += response.data.length;

    if (!response.next_page) {
      page = 1;
      await setCursor(db, "1");
      log.info("tms.sync_complete", { events, pages: pages + 1 });
      return { pages: pages + 1, events, finished: true };
    }
    page = response.next_page;
    await setCursor(db, String(page));
  }

  log.info("tms.sync_partial", { events, pages, nextPage: page });
  return { pages, events, finished: false };
}

async function setCursor(db: Db, value: string): Promise<void> {
  await db.run("DELETE FROM sync_state WHERE key = ?", [CURSOR_KEY]);
  await db.run("INSERT INTO sync_state (key, value) VALUES (?, ?)", [CURSOR_KEY, value]);
}

export async function upsertNdrEvent(db: Db, event: NdrEvent): Promise<void> {
  await db.run(
    `INSERT INTO ndr_events (ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at,
       payment_mode, cod_amount, city, pincode, customer_name, phone, language, items, status, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (awb) DO UPDATE SET
       reason_code = excluded.reason_code, courier_remark = excluded.courier_remark,
       attempt_no = excluded.attempt_no, payment_mode = excluded.payment_mode,
       status = excluded.status, synced_at = excluded.synced_at`,
    [
      event.ndr_id,
      event.awb,
      event.brand,
      event.reason_code,
      event.courier_remark,
      event.attempt_no,
      event.attempted_at,
      event.payment_mode,
      event.cod_amount,
      event.address?.city ?? "",
      event.address?.pincode ?? "",
      event.customer?.name ?? "",
      event.customer?.phone ?? "",
      event.customer?.preferred_language ?? null,
      JSON.stringify(event.items ?? []),
      event.status ?? "open",
      new Date().toISOString(),
    ],
  );
}

export interface StoredNdr {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark: string;
  attempt_no: number;
  payment_mode: string;
  cod_amount: number;
  city: string;
  pincode: string;
  customer_name: string;
  phone: string;
  language: string | null;
}

export async function getNdrByAwb(db: Db, awb: string): Promise<StoredNdr | undefined> {
  return db.get<StoredNdr>("SELECT * FROM ndr_events WHERE awb = ?", [awb]);
}
