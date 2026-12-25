import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env } from "../lib/env.ts";

export type Row = Record<string, unknown>;

export interface Db {
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<void>;
  exec(sql: string): Promise<void>;
}

/** Local development and tests: a real SQL database with no server to run. */
class SqliteDb implements Db {
  private db: DatabaseSync;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL;");
  }
  async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }
  async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return this.db.prepare(sql).get(...(params as never[])) as T | undefined;
  }
  async run(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as never[]));
  }
  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }
}

/**
 * Production: Postgres on Neon over its HTTP SQL endpoint, so serverless
 * functions need no socket pool and no extra driver dependency.
 */
class NeonDb implements Db {
  private endpoint: string;
  private connectionString: string;
  constructor(connectionString: string) {
    this.connectionString = connectionString;
    this.endpoint = `https://${new URL(connectionString).host}/sql`;
  }
  private toPg(sql: string): string {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
  }
  private async query(sql: string, params: unknown[]): Promise<Row[]> {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Neon-Connection-String": this.connectionString,
        "Neon-Raw-Text-Output": "true",
        "Neon-Array-Mode": "false",
      },
      body: JSON.stringify({ query: this.toPg(sql), params }),
    });
    const body = (await res.json()) as { rows?: Row[]; message?: string };
    if (!res.ok) throw new Error(`neon sql failed: ${res.status} ${body.message ?? ""}`);
    return body.rows ?? [];
  }
  all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.query(sql, params) as Promise<T[]>;
  }
  async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    const rows = await this.query(sql, params);
    return rows[0] as T | undefined;
  }
  async run(sql: string, params: unknown[] = []): Promise<void> {
    await this.query(sql, params);
  }
  async exec(sql: string): Promise<void> {
    // Neon's HTTP endpoint runs one statement per request, so a schema file
    // goes through statement by statement.
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map((statement) => statement.trim())
      .filter(Boolean);
    for (const statement of statements) await this.query(statement, []);
  }
}

let singleton: Db | undefined;

export function getDb(): Db {
  if (!singleton) {
    singleton = env.databaseUrl.startsWith("postgres")
      ? new NeonDb(env.databaseUrl)
      : new SqliteDb(env.sqlitePath);
  }
  return singleton;
}

/** Test helper: a throwaway in-memory database with the schema applied. */
export async function createTestDb(): Promise<Db> {
  const db = new SqliteDb(":memory:");
  const schema = readFileSync(join(process.cwd(), "src/db/schema.sql"), "utf8");
  await db.exec(schema);
  return db;
}
