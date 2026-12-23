import { randomUUID } from "node:crypto";
import { db, now } from "../db.ts";
import type { ActionInput } from "./executor.ts";

export type Confirmation = {
  id: string;
  threadId: string;
  actionId: string;
  input: ActionInput;
  reason: string;
  status: "pending" | "approved" | "declined" | "expired";
};

export type Approver = (request: {
  threadId: string;
  actionId: string;
  input: ActionInput;
  reason: string;
  signal?: AbortSignal;
}) => Promise<boolean>;

const WAIT_MS = 10 * 60_000;

/**
 * Parks the tool call until the person decides in the UI. The model only ever
 * sees the outcome, so it has no way to approve its own request.
 */
export const askPerson: Approver = async ({ threadId, actionId, input, reason, signal }) => {
  const id = randomUUID();
  db()
    .prepare(
      `INSERT INTO confirmations(id, thread_id, action_id, input, reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .run(id, threadId, actionId, JSON.stringify(input), reason, now());
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline && !signal?.aborted) {
    const row = db().prepare("SELECT status FROM confirmations WHERE id = ?").get(id);
    if (row?.status === "approved") return true;
    if (row?.status === "declined") return false;
    await new Promise((done) => setTimeout(done, 300));
  }
  db()
    .prepare("UPDATE confirmations SET status = 'expired' WHERE id = ? AND status = 'pending'")
    .run(id);
  return false;
};

export function pendingConfirmations(threadId: string): Confirmation[] {
  return db()
    .prepare(
      "SELECT * FROM confirmations WHERE thread_id = ? AND status = 'pending' ORDER BY created_at",
    )
    .all(threadId)
    .map((row) => ({
      id: String(row.id),
      threadId: String(row.thread_id),
      actionId: String(row.action_id),
      input: JSON.parse(String(row.input)),
      reason: String(row.reason),
      status: "pending",
    }));
}

/** Returns false when the request was already decided or never existed. */
export function decideConfirmation(id: string, approved: boolean): boolean {
  const result = db()
    .prepare("UPDATE confirmations SET status = ? WHERE id = ? AND status = 'pending'")
    .run(approved ? "approved" : "declined", id);
  return Number(result.changes) === 1;
}
