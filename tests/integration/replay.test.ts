/** Fresh-agent replay against an in-memory product, with a scripted model. */
import { createAnthropic } from "@ai-sdk/anthropic";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startFakeAnthropic } from "../e2e/fake-anthropic.ts";

process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-replay-"));
const { closeDb } = await import("../../src/server/db.ts");
const { saveSecret } = await import("../../src/server/vault/vault.ts");
const { getAction, listActions } = await import("../../src/server/catalog/store.ts");
const { brevo } = await import("../../src/server/products/brevo.ts");
const { ReplaySession, replayOrder } = await import("../../src/server/replay/replay.ts");

const lists: { id: number; name: string }[] = [{ id: 5, name: "Newsletter" }];
const hits: string[] = [];
let ignoreWrites = false;
const product: typeof fetch = async (url, init) => {
  const { pathname } = new URL(String(url));
  const method = init?.method ?? "GET";
  hits.push(`${method} ${pathname}`);
  const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  if (method === "POST" && pathname === "/v3/contacts/lists") {
    const id = 100 + lists.length;
    if (!ignoreWrites) lists.push({ id, name: JSON.parse(String(init!.body)).name });
    return json(201, { id });
  }
  if (method === "POST" && pathname === "/v3/contacts/folders") return json(201, { id: 77 });
  if (method === "PUT") return json(204, null);
  if (method === "DELETE") {
    const index = lists.findIndex((l) => pathname === `/v3/contacts/lists/${l.id}`);
    if (index >= 0) lists.splice(index, 1);
    return json(204, null);
  }
  if (pathname === "/v3/contacts/lists") return json(200, { lists, count: lists.length });
  const one = lists.find((l) => pathname === `/v3/contacts/lists/${l.id}`);
  return one ? json(200, one) : json(404, { code: "document_not_found", message: "List ID does not exist" });
};

let fake: Awaited<ReturnType<typeof startFakeAnthropic>>;
let plan: (name: string) => { actionId: string; path?: object; body?: object }[];
beforeAll(async () => {
  saveSecret("product_api_key", "xkeysib-test");
  fake = await startFakeAnthropic(({ lastUser, toolResults }) => {
    const input = plan(lastUser.match(/agent-test-\w{6}-\d+/)?.[0] ?? "")[toolResults];
    return input ? { tool: { name: "execute_action", input } } : { text: "Done." };
  });
});
afterAll(() => { fake.close(); closeDb(); rmSync(process.env.BREVO_AGENT_DATA_DIR!, { recursive: true, force: true }); });

const session = () => new ReplaySession(brevo, { fetch: product, model: createAnthropic({ apiKey: "x", baseURL: fake.url })("claude-sonnet-test") });
const create = (name: string) => ({ actionId: "contacts.create_list", body: { name, folderId: 1 } });

it("passes a creation only after a separate read finds it", async () => {
  const s = session();
  plan = (name) => [create(name)];
  // The folder is not a test item, so the first attempt is refused.
  expect((await s.replay(getAction("contacts.create_list")!)).status).toBe("untested");
  expect(lists).toHaveLength(1);

  // It creates its own folder, whose ID is then allowed.
  plan = (name) => [{ actionId: "contacts.create_folder", body: { name } }];
  await s.replay(getAction("contacts.create_folder")!);
  plan = (name) => [{ actionId: "contacts.create_list", body: { name, folderId: 77 } }];
  const action = getAction("contacts.create_list")!;
  const record = await s.replay(action);
  expect(record).toMatchObject({ status: "passed", responseStatus: 201, check: { confirmed: true } });
  expect(getAction("contacts.create_list")!.replay.status).toBe("passed");
  expect(s.testItems.map((i) => i.action)).toEqual(["contacts.create_folder", "contacts.create_list"]);

  ignoreWrites = true;
  expect((await s.replay(action)).status).toBe("untested");
  ignoreWrites = false;
});

it("never touches items it did not create, and never deletes", async () => {
  const before = hits.filter((h) => !h.startsWith("GET")).length;
  plan = (name) => [
    { actionId: "contacts.update_list", path: { listId: 5 }, body: { name } },
    { actionId: "contacts.delete_list", path: { listId: 5 } },
  ];
  expect((await session().replay(getAction("contacts.update_list")!)).status).toBe("untested");
  expect(hits.filter((h) => !h.startsWith("GET"))).toHaveLength(before);
});

it("deletes only its own test items, and proves the item is gone", async () => {
  const s = new ReplaySession(brevo, { clean: true, fetch: product, model: createAnthropic({ apiKey: "x", baseURL: fake.url })("claude-sonnet-test") });
  plan = (name) => [{ actionId: "contacts.create_folder", body: { name } }];
  await s.replay(getAction("contacts.create_folder")!);
  plan = (name) => [{ actionId: "contacts.create_list", body: { name, folderId: 77 } }];
  await s.replay(getAction("contacts.create_list")!);
  const own = Number(s.testItems.at(-1)!.id);

  // A real list, then a contact that happens to share the test list's number.
  const deletes = () => hits.filter((h) => h.startsWith("DELETE"));
  plan = () => [{ actionId: "contacts.delete_list", path: { listId: 5 } }, { actionId: "contacts.delete_contact", path: { identifier: own } }];
  expect((await s.replay(getAction("contacts.delete_list")!)).status).toBe("untested");
  expect(deletes()).toEqual([]);

  plan = () => [{ actionId: "contacts.delete_list", path: { listId: own } }];
  expect(await s.replay(getAction("contacts.delete_list")!)).toMatchObject({ status: "passed", check: { status: 404, confirmed: true } });
  expect(await s.cleanUp()).toEqual([]);
  expect(deletes()).toEqual([`DELETE /v3/contacts/lists/${own}`, "DELETE /v3/contacts/folders/77"]);
  expect(lists.some((l) => l.id === 5)).toBe(true);
});

it("refuses to put a real person in a test list", async () => {
  const before = hits.length;
  plan = () => [{ actionId: "contacts.add_contact_to_list", path: { listId: 5 }, body: { emails: ["maria@corp.com"] } }];
  expect((await session().replay(getAction("contacts.add_contact_to_list")!)).status).toBe("untested");
  expect(hits.length).toBe(before);
});

it("checks a read with a second call and reports a product error as failed", async () => {
  plan = () => [{ actionId: "contacts.get_lists" }];
  expect((await session().replay(getAction("contacts.get_lists")!)).status).toBe("passed");
  plan = () => [{ actionId: "contacts.get_list", path: { listId: 999 } }];
  expect(await session().replay(getAction("contacts.get_list")!)).toMatchObject({ status: "failed", note: "Brevo answered 404: List ID does not exist." });
});

it("queues only reads and plain writes, creations before edits", () => {
  const queue = replayOrder(listActions("brevo"));
  expect(queue.every((a) => a.risk === "read" || a.risk === "write")).toBe(true);
  const at = (id: string) => queue.findIndex((a) => a.id === id);
  expect(at("contacts.create_list")).toBeLessThan(at("contacts.update_list"));
});
