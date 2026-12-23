/** Starting over must leave nothing behind, even with work in progress. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV3 } from "ai/test";
import { afterAll, expect, it } from "vitest";

const dir = (process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-reset-")));
const { closeDb, db, setSetting } = await import("../../src/server/db.ts");
const { saveSecret, secretStatus, readSecret } = await import("../../src/server/vault/vault.ts");
const { getAction, listActions, upsertActions } = await import("../../src/server/catalog/store.ts");
const { executeAction } = await import("../../src/server/agent/executor.ts");
const { startDiscovery } = await import("../../src/server/discovery/engine.ts");
const { latestRun } = await import("../../src/server/discovery/runs.ts");
const { createThread, listThreads } = await import("../../src/server/threads.ts");
const { eraseEverything } = await import("../../src/server/reset.ts");
const { brevo } = await import("../../src/server/products/brevo.ts");

afterAll(() => { closeDb(); rmSync(dir, { recursive: true, force: true }); });
const rows = (table: string) => Number(db().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);

it("erases everything and keeps the catalog that comes with the app", async () => {
  const shipped = listActions().length;
  const account = listActions().find((a) => a.request.path === "/account")!;
  upsertActions([{ ...account, id: "account.found_here", visibility: "private" }]);
  saveSecret("llm", "sk-ant-secret-value", { provider: "anthropic" });
  saveSecret("product_api_key", "xkeysib-secret-value");
  setSetting("product_url", "https://brevo.com/");
  createThread("chat", "A very private title", [{ role: "user", content: "hi" }]);
  const oldKey = readFileSync(join(dir, "master.key"));

  // A call that answers only after the wipe must not leave a record.
  let answer = (_: Response) => undefined as void;
  const late = executeAction(account, {}, { product: brevo, fetch: (() => new Promise<Response>((done) => { answer = done; })) as unknown as typeof fetch });
  await eraseEverything();
  answer(Response.json({ email: "me@example.com" }));
  await late;

  for (const table of ["vault", "threads", "runs", "run_events", "executions", "replays", "traces", "confirmations"]) expect(rows(table), table).toBe(0);
  expect(secretStatus("llm").saved).toBe(false);
  expect(listThreads()).toEqual([]);
  expect(listActions()).toHaveLength(shipped);
  expect(getAction("account.found_here")).toBeNull();
  for (const file of ["app.db", "app.db-wal"]) if (existsSync(join(dir, file))) expect(readFileSync(join(dir, file)).includes("A very private title"), file).toBe(false);
  // The vault still works afterwards, with a new key.
  saveSecret("llm", "again");
  expect(readSecret("llm")).toBe("again");
  expect(readFileSync(join(dir, "master.key")).equals(oldKey)).toBe(false);
});

it("stops a running discovery and saves nothing it found", async () => {
  const server = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<title>Home</title><h1>Home</h1>"); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  saveSecret("product_session", JSON.stringify({ cookies: [], origins: [], headers: {} }));
  let asked = () => undefined as void;
  const thinking = new Promise<void>((done) => { asked = done; });
  const model = new MockLanguageModelV3({
    doGenerate: ({ abortSignal }) => { asked(); return new Promise((_, fail) => abortSignal!.addEventListener("abort", () => fail(abortSignal!.reason))); },
  });
  startDiscovery({ ...brevo, id: "fake", hosts: /^127\.0\.0\.1$/, appUrl: `${origin}/`, loginUrl: origin, openApiUrl: null, apiKey: null }, { model, headless: true });
  await thinking;
  await eraseEverything();
  expect(latestRun()).toBeNull();
  expect(rows("run_events")).toBe(0);
  expect(secretStatus("product_session").saved).toBe(false);
  server.close();
}, 30_000);
