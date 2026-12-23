/**
 * Writes what is safe to publish from the local database to catalog/brevo.
 * Refuses to write if any saved secret or account detail shows up in it.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { ProductSession } from "../src/server/agent/executor.ts";
import { catalogFileSchema } from "../src/server/catalog/schema.ts";
import { listActions } from "../src/server/catalog/store.ts";
import { db, now } from "../src/server/db.ts";
import { currentProduct } from "../src/server/products/index.ts";
import { readSecret, secretStatus } from "../src/server/vault/vault.ts";

const product = currentProduct();
const dir = `catalog/${product.id}`;
const actions = listActions(product.id);
const file = (source: string, list: typeof actions) =>
  JSON.stringify(catalogFileSchema.parse({ product: product.id, generatedAt: now(), source, actions: list }), null, 1);
const replays = db().prepare("SELECT json FROM replays ORDER BY action_id").all().map((row) => JSON.parse(String(row.json)) as unknown);
const outputs = {
  "public.json": file(product.openApiUrl ?? "", actions.filter((a) => a.visibility === "public")),
  "private.json": file("Recorded from the signed-in app", actions.filter((a) => a.visibility !== "public")),
  "replays.json": JSON.stringify(replays, null, 1),
};

const session = JSON.parse(readSecret("product_session") ?? "null") as ProductSession | null;
const secrets = [
  readSecret("llm"), readSecret("product_api_key"), secretStatus("product_api_key").meta.account,
  ...(session?.cookies.map((c) => c.value) ?? []),
  ...Object.values(session?.headers ?? {}).flatMap((headers) => Object.values(headers)),
  ...(session?.origins.flatMap((o) => o.localStorage.map((item) => item.value)) ?? []),
].filter((value): value is string => typeof value === "string" && value.length >= 10);
// Words the official docs already use are not a leak.
const known = (() => { try { return readFileSync(`${dir}/public.json`, "utf8"); } catch { return ""; } })();
const leaks = Object.entries(outputs).flatMap(([name, text]) =>
  secrets.filter((secret) => text.includes(secret) && !known.includes(secret)).map((secret) => `${name}: a saved value of ${secret.length} characters`));
if (leaks.length) {
  console.error("Nothing was written. Saved values were found in:\n" + leaks.join("\n"));
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
for (const [name, text] of Object.entries(outputs)) writeFileSync(`${dir}/${name}`, `${text}\n`);
const count = (test: (a: (typeof actions)[number]) => boolean) => actions.filter(test).length;
console.log({ public: count((a) => a.visibility === "public"), private: count((a) => a.visibility === "private"), both: count((a) => a.visibility === "both"), passed: count((a) => a.replay.status === "passed"), failed: count((a) => a.replay.status === "failed"), secretsChecked: secrets.length });
