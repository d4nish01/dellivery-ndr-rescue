function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Every value has a safe default so the app boots for a demo; only the TMS key is required. */
export const env = {
  tmsBaseUrl: (process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net").replace(/\/$/, ""),
  tmsApiKey: process.env.TMS_API_KEY ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  sqlitePath: process.env.SQLITE_PATH ?? ".data/app.db",
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
  evalHooksEnabled: (process.env.EVAL_HOOKS_ENABLED ?? "true").toLowerCase() !== "false",
  reminderDelayMinutes: num(process.env.REMINDER_DELAY_MINUTES, 45),
  maxTurns: num(process.env.MAX_TURNS, 12),
  piiSalt: process.env.PII_SALT ?? "dev-salt",
  tmsRequestsPerMinute: num(process.env.TMS_RPM, 25),
} as const;
