import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, db, now } from "../db.ts";

export type SecretId = "llm" | "product_api_key" | "product_session";

/** Non-secret facts the UI may show. Never put a value or part of one here. */
export type SecretMeta = Record<string, string | number | boolean | null>;
export type SecretStatus = { saved: boolean; meta: SecretMeta; updatedAt: string | null };

function masterKey(): Buffer {
  const file = join(dataDir(), "master.key");
  if (!existsSync(file)) {
    try {
      writeFileSync(file, randomBytes(32), { mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const key = readFileSync(file);
  if (key.length !== 32) throw new Error("The vault key file is damaged.");
  return key;
}

export function saveSecret(id: SecretId, value: string, meta: SecretMeta = {}): void {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  db()
    .prepare(
      `INSERT INTO vault(id, iv, tag, data, meta, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET iv = excluded.iv, tag = excluded.tag,
         data = excluded.data, meta = excluded.meta, updated_at = excluded.updated_at`,
    )
    .run(id, iv, cipher.getAuthTag(), data, JSON.stringify(meta), now());
}

/** Server-side only. Callers must never return this to the browser or a model. */
export function readSecret(id: SecretId): string | null {
  const row = db().prepare("SELECT iv, tag, data FROM vault WHERE id = ?").get(id);
  if (!row) return null;
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), row.iv as Uint8Array);
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(row.tag as Uint8Array);
  return Buffer.concat([
    decipher.update(row.data as Uint8Array),
    decipher.final(),
  ]).toString("utf8");
}

export function secretStatus(id: SecretId): SecretStatus {
  const row = db().prepare("SELECT meta, updated_at FROM vault WHERE id = ?").get(id);
  return row
    ? { saved: true, meta: JSON.parse(String(row.meta)), updatedAt: String(row.updated_at) }
    : { saved: false, meta: {}, updatedAt: null };
}

export function deleteSecret(id: SecretId): void {
  db().prepare("DELETE FROM vault WHERE id = ?").run(id);
}
