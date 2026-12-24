import { readFileSync } from "node:fs";
import { getDb } from "../src/db/index.ts";
import { env } from "../src/lib/env.ts";

const db = getDb();
await db.exec(readFileSync("src/db/schema.sql", "utf8"));
console.log(`schema applied to ${env.databaseUrl ? "postgres (Neon)" : env.sqlitePath}`);
