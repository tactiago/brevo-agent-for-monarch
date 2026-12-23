import { randomUUID } from "node:crypto";
import { db, now } from "./db.ts";

export type ThreadKind = "chat" | "discovery";

export function createThread(kind: ThreadKind, title: string, messages: unknown[] = []) {
  const id = randomUUID();
  db()
    .prepare("INSERT INTO threads(id, title, kind, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, title, kind, JSON.stringify(messages), now(), now());
  return { id, title, kind };
}

/** Reuses an untouched chat, so clicking "New chat" twice leaves no clutter. */
export function openEmptyChat() {
  const row = db().prepare("SELECT id FROM threads WHERE kind = 'chat' AND messages = '[]' ORDER BY updated_at DESC LIMIT 1").get();
  return row ? { id: String(row.id) } : createThread("chat", "New chat");
}

export function listThreads() {
  return db()
    .prepare("SELECT id, title, kind, updated_at FROM threads WHERE messages != '[]' ORDER BY updated_at DESC LIMIT 200")
    .all()
    .map((r) => ({ id: String(r.id), title: String(r.title), kind: String(r.kind) as ThreadKind, updatedAt: String(r.updated_at) }));
}

export function getThread(id: string) {
  const r = db().prepare("SELECT * FROM threads WHERE id = ?").get(id);
  return r
    ? { id: String(r.id), title: String(r.title), kind: String(r.kind) as ThreadKind, messages: JSON.parse(String(r.messages)) as unknown[] }
    : null;
}

export function saveThread(id: string, patch: { title?: string; messages?: unknown[] }): boolean {
  const result = db()
    .prepare("UPDATE threads SET title = COALESCE(?, title), messages = COALESCE(?, messages), updated_at = ? WHERE id = ?")
    .run(patch.title ?? null, patch.messages ? JSON.stringify(patch.messages) : null, now(), id);
  return Number(result.changes) === 1;
}

export const deleteThread = (id: string) => void db().prepare("DELETE FROM threads WHERE id = ?").run(id);
