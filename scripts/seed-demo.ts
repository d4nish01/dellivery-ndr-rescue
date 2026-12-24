/**
 * Warms the local cache from the NDR feed so the console has content right
 * after a deploy. The TMS stays the source of truth; this is a cache fill.
 */
import { getDb } from "../src/db/index.ts";
import { TmsClient } from "../src/tms/client.ts";
import { syncNdrEvents } from "../src/tms/sync.ts";
import { env } from "../src/lib/env.ts";

const pages = Number(process.argv[2] ?? 4);
if (!env.tmsApiKey) {
  console.error("TMS_API_KEY is not set");
  process.exit(1);
}

const db = getDb();
const client = new TmsClient({ apiKey: env.tmsApiKey });
console.log(JSON.stringify(await syncNdrEvents({ db, client }, { maxPages: pages })));
