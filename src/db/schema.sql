-- Portable SQL subset: works on SQLite (local dev, tests) and Postgres (Neon, production).
-- Timestamps are ISO-8601 text, booleans are integers, JSON is text.

CREATE TABLE IF NOT EXISTS ndr_events (
  ndr_id            TEXT PRIMARY KEY,
  awb               TEXT NOT NULL UNIQUE,
  brand             TEXT,
  reason_code       TEXT NOT NULL,
  courier_remark    TEXT,
  attempt_no        INTEGER,
  attempted_at      TEXT,
  payment_mode      TEXT,
  cod_amount        INTEGER,
  city              TEXT,
  pincode           TEXT,
  customer_name     TEXT,
  phone             TEXT,
  language          TEXT,
  items             TEXT,
  status            TEXT,
  synced_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id                TEXT PRIMARY KEY,
  awb               TEXT NOT NULL,
  ndr_id            TEXT,
  brand             TEXT,
  reason_code       TEXT NOT NULL,
  language          TEXT NOT NULL,
  status            TEXT NOT NULL,           -- active | handed_off | closed
  outcome           TEXT,                     -- reattempt | address_update | prepaid | rto | opt_out | close_politely | no_reply
  outcome_detail    TEXT,
  state             TEXT NOT NULL,            -- playbook state, JSON
  tms_api_key       TEXT NOT NULL,            -- per-conversation key from the eval hook; never logged
  handed_off        INTEGER NOT NULL DEFAULT 0,
  reminder_sent_at  TEXT,
  customer_turns    INTEGER NOT NULL DEFAULT 0,
  llm_calls         INTEGER NOT NULL DEFAULT 0,
  llm_tokens        INTEGER NOT NULL DEFAULT 0,
  off_topic_count   INTEGER NOT NULL DEFAULT 0,
  source            TEXT NOT NULL DEFAULT 'web',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  closed_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_conversations_awb ON conversations (awb);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON conversations (status);

CREATE TABLE IF NOT EXISTS messages (
  id                TEXT PRIMARY KEY,
  conversation_id   TEXT NOT NULL,
  role              TEXT NOT NULL,            -- customer | agent | ops | system
  text              TEXT NOT NULL,
  language          TEXT,
  meta              TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS tms_actions (
  id                TEXT PRIMARY KEY,
  conversation_id   TEXT,
  awb               TEXT NOT NULL,
  action            TEXT NOT NULL,            -- reattempt | address | payment_mode | rto | opt_out
  idempotency_key   TEXT NOT NULL UNIQUE,
  request           TEXT,
  status            TEXT NOT NULL,            -- pending | succeeded | reconciled | failed
  http_status       INTEGER,
  response          TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0,
  error             TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tms_actions_awb ON tms_actions (awb);

CREATE TABLE IF NOT EXISTS sync_state (
  key               TEXT PRIMARY KEY,
  value             TEXT NOT NULL
);
