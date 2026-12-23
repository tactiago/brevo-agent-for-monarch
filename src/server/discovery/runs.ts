import { randomUUID } from "node:crypto";
import { db, now } from "../db.ts";

export type RunStats = {
  publicActions: number;
  privateActions: number;
  screens: number;
  blocked: number;
  tokens: number;
};
export type RunEventKind = "phase" | "screen" | "action" | "blocked" | "note" | "error" | "done";
export type RunStatus = "running" | "completed" | "stopped" | "failed";

/** Persists progress as it happens, so any tab can follow or reopen a run. */
export class DiscoveryRun {
  readonly id = randomUUID();
  readonly controller = new AbortController();
  /** Unlike a stop, throws away what was found instead of saving it. */
  readonly discard = new AbortController();
  readonly stats: RunStats = { publicActions: 0, privateActions: 0, screens: 0, blocked: 0, tokens: 0 };

  constructor(product: string) {
    db()
      .prepare("INSERT INTO runs(id, product, status, stats, started_at) VALUES (?, ?, 'running', ?, ?)")
      .run(this.id, product, JSON.stringify(this.stats), now());
  }

  event(kind: RunEventKind, message: string, data?: unknown): void {
    db()
      .prepare("INSERT INTO run_events(run_id, kind, message, data, at) VALUES (?, ?, ?, ?, ?)")
      .run(this.id, kind, message, data === undefined ? null : JSON.stringify(data), now());
    db().prepare("UPDATE runs SET stats = ? WHERE id = ?").run(JSON.stringify(this.stats), this.id);
  }

  finish(status: RunStatus, error?: string): void {
    db()
      .prepare("UPDATE runs SET status = ?, stats = ?, error = ?, ended_at = ? WHERE id = ?")
      .run(status, JSON.stringify(this.stats), error ?? null, now(), this.id);
  }
}

export function getRun(id: string) {
  const row = db().prepare("SELECT * FROM runs WHERE id = ?").get(id);
  return row ? toRun(row) : null;
}

export function latestRun() {
  const row = db().prepare("SELECT * FROM runs ORDER BY started_at DESC LIMIT 1").get();
  return row ? toRun(row) : null;
}

const toRun = (row: Record<string, unknown>) => ({
  id: String(row.id),
  product: String(row.product),
  status: String(row.status) as RunStatus,
  stats: JSON.parse(String(row.stats)) as RunStats,
  error: row.error ? String(row.error) : null,
  startedAt: String(row.started_at),
  endedAt: row.ended_at ? String(row.ended_at) : null,
});

export function runEvents(runId: string, after = 0) {
  return db()
    .prepare("SELECT seq, kind, message, data, at FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq LIMIT 500")
    .all(runId, after)
    .map((row) => ({
      seq: Number(row.seq),
      kind: String(row.kind) as RunEventKind,
      message: String(row.message),
      data: row.data ? JSON.parse(String(row.data)) : null,
      at: String(row.at),
    }));
}

/** A process that died mid-run leaves "running" behind; nothing resumes it. */
export function closeOrphanRuns(activeId: string | null): void {
  db()
    .prepare("UPDATE runs SET status = 'failed', error = 'The app was closed during this run.', ended_at = ? WHERE status = 'running' AND id IS NOT ?")
    .run(now(), activeId);
}
