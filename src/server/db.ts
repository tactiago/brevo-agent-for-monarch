import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function dataDir(): string {
  const dir = resolve(/* turbopackIgnore: true */ process.env.BREVO_AGENT_DATA_DIR ?? ".data");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS vault (
  id TEXT PRIMARY KEY, iv BLOB NOT NULL, tag BLOB NOT NULL, data BLOB NOT NULL,
  meta TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY, product TEXT NOT NULL, visibility TEXT NOT NULL,
  category TEXT NOT NULL, risk TEXT NOT NULL, json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, product TEXT NOT NULL, status TEXT NOT NULL,
  stats TEXT NOT NULL, error TEXT, started_at TEXT NOT NULL, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS run_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL,
  kind TEXT NOT NULL, message TEXT NOT NULL, data TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_events_run ON run_events(run_id, seq);
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
  messages TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, action_id TEXT NOT NULL,
  input TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY, thread_id TEXT, action_id TEXT NOT NULL,
  request TEXT NOT NULL, status INTEGER, ok INTEGER NOT NULL,
  response TEXT, duration_ms INTEGER NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS replays (
  action_id TEXT PRIMARY KEY, json TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, model TEXT, usage TEXT,
  duration_ms INTEGER, detail TEXT, at TEXT NOT NULL
);
`;

// Survives Next.js hot reloads, which re-evaluate modules.
const store = globalThis as unknown as { __brevoDb?: DatabaseSync; __brevoWipes?: number };

export function db(): DatabaseSync {
  if (!store.__brevoDb) {
    const file = join(dataDir(), "app.db");
    const database = new DatabaseSync(file);
    database.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    database.exec(SCHEMA);
    chmodSync(file, 0o600);
    store.__brevoDb = database;
  }
  return store.__brevoDb;
}

export function closeDb(): void {
  store.__brevoDb?.close();
  store.__brevoDb = undefined;
}

/** Changes when everything is erased, so work that began before does not save its result. */
export const dataVersion = () => store.__brevoWipes ?? 0;

/** Empties every table, scrubs the file and drops the key that unlocked the vault. */
export function wipeData(): void {
  const database = db();
  const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  database.exec("PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
  try {
    for (const { name } of tables) database.exec(`DELETE FROM "${String(name)}"`);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  store.__brevoWipes = dataVersion() + 1;
  rmSync(join(dataDir(), "master.key"), { force: true });
  database.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
}

export const now = () => new Date().toISOString();

export function getSetting(key: string): string | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? String(row.value) : null;
}

export function setSetting(key: string, value: string): void {
  db()
    .prepare(
      "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}
