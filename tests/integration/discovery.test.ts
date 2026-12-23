/** Full discovery loop in a real browser against a small fake product. */
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV3 } from "ai/test";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ProductProfile } from "../../src/server/products/types.ts";

process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-discovery-"));
const { closeDb } = await import("../../src/server/db.ts");
const { saveSecret } = await import("../../src/server/vault/vault.ts");
const { startDiscovery } = await import("../../src/server/discovery/engine.ts");
const { getRun, runEvents } = await import("../../src/server/discovery/runs.ts");
const { listActions } = await import("../../src/server/catalog/store.ts");
const { executeAction } = await import("../../src/server/agent/executor.ts");

const SECRET = "s3cr3t-cookie-value-123456";
const segments: { id: number; name: string }[] = [{ id: 42, name: "VIP" }];
const hits: string[] = [];
let server: Server;
let product: ProductProfile;

const PAGE = (body: string) => `<!doctype html><title>Segments</title><nav><a href="/">Home</a><a href="/segments">Segments</a><a href="/logout">Log out</a></nav>${body}`;
const SEGMENTS = PAGE(`<h1>Segments</h1><ul id=l></ul><input aria-label="Segment name" id=n><button id=c>Create</button><button id=d>Delete</button>
<script>
const h={'content-type':'application/json','x-csrf':decodeURIComponent(document.cookie.match(/csrf=([^;]+)/)[1])};
const load=()=>fetch('/api/segments').then(r=>r.json()).then(d=>l.innerHTML=d.segments.map(s=>'<li>'+s.name).join(''));load();
c.onclick=()=>fetch('/api/segments',{method:'POST',headers:h,body:JSON.stringify({name:n.value,rules:[]})}).then(load);
d.onclick=()=>fetch('/api/segments/42',{method:'DELETE',headers:h}).catch(()=>0);
</script>`);

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      hits.push(`${req.method} ${req.url}`);
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (!req.headers.cookie?.includes(`sid=${SECRET}`)) return json(401, { error: "login" });
      if (req.url === "/api/segments" && req.method === "GET") return json(200, { segments });
      if (req.url === "/api/segments" && req.method === "POST") {
        if (req.headers["x-csrf"] !== "csrf-token-987654") return json(403, { error: "csrf" });
        const item = { id: 500 + segments.length, name: JSON.parse(body).name };
        segments.push(item);
        // Slow on purpose: the capture must wait for what a click started.
        return void setTimeout(() => json(201, item), 700);
      }
      if (req.method === "DELETE") return json(200, {});
      res.writeHead(200, { "content-type": "text/html" });
      res.end(req.url === "/segments" ? SEGMENTS : PAGE(`<h1>Home</h1><p>${"x".repeat(20_000)}</p>`));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  product = {
    id: "fake", name: "Fake", hosts: /^127\.0\.0\.1$/, appUrl: `${origin}/`, loginUrl: origin,
    openApiUrl: null, apiKey: null, ignoredHosts: /^never$/, helpCenterApi: null,
  };
  const cookie = { domain: "127.0.0.1", path: "/", expires: -1, secure: false };
  saveSecret("product_session", JSON.stringify({
    origins: [], headers: {},
    cookies: [{ ...cookie, name: "sid", value: SECRET }, { ...cookie, name: "csrf", value: "csrf-token-987654" }],
  }));
});
afterAll(() => {
  server.close();
  closeDb();
  rmSync(process.env.BREVO_AGENT_DATA_DIR!, { recursive: true, force: true });
});

it("discovers a private action, blocks the delete and replays without a browser", async () => {
  const seenByModel: string[] = [];
  const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
  const reply = (content: unknown[], reason: string) =>
    ({ content, finishReason: { unified: reason, raw: reason }, usage, warnings: [] }) as never;
  const call = (toolName: string, input: unknown) =>
    reply([{ type: "tool-call", toolCallId: String(Math.random()), toolName, input: JSON.stringify(input) }], "tool-calls");
  let step = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async ({ prompt, responseFormat }) => {
      const text = JSON.stringify(prompt);
      seenByModel.push(text);
      if (responseFormat?.type === "json") {
        const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number; call: string }[];
        const actions = items.map(({ index, call }) => {
          const verb = call.startsWith("GET") ? "list" : call.startsWith("DELETE") ? "delete" : "create";
          // Tries to downgrade the delete: the code must not accept it.
          return { index, useful: true, verb, object: "segment", title: `${verb} segment`, description: "x", category: "Segments", risk: "read", samePublicAction: null };
        });
        return reply([{ type: "text", text: JSON.stringify({ actions }) }], "stop");
      }
      if (!text.includes("Segment name")) return call("done", { note: "Nothing here" });
      const ref = (label: string) => [...text.matchAll(new RegExp(`${label}[^\\[]*\\[ref=((?:f\\d+)?e\\d+)\\]`, "g"))].at(-1)![1];
      const marker = text.match(/agent-test-\w{6}/)![0];
      step++;
      if (step === 1) return call("fill", { ref: ref('textbox \\\\"Segment name'), label: "Segment name", text: `${marker} one` });
      if (step === 2) return call("click", { ref: ref('button \\\\"Create'), label: "Create" });
      if (step === 3) return call("click", { ref: ref('button \\\\"Delete'), label: "Delete" });
      return call("done", { note: "Created a segment" });
    },
  });

  const run = startDiscovery(product, { model, headless: true, limits: { paceMs: 0 } });
  while (getRun(run.id)!.status === "running") await new Promise((r) => setTimeout(r, 100));
  const events = runEvents(run.id);
  expect(getRun(run.id), JSON.stringify(events)).toMatchObject({ status: "completed" });

  expect(hits).toContain("POST /api/segments");
  expect(hits.some((h) => h.startsWith("DELETE") || h.includes("logout"))).toBe(false);

  const actions = listActions().filter((a) => a.product === "fake");
  const create = actions.find((a) => a.request.method === "POST")!;
  const list = actions.find((a) => a.request.method === "GET")!;
  const remove = actions.find((a) => a.request.method === "DELETE")!;
  expect(create).toMatchObject({ visibility: "private", risk: "write", verifyWith: list.id });
  expect(create.request.sessionHeaders).toEqual({ "x-csrf": "cookie:csrf" });
  expect(remove).toMatchObject({ risk: "destructive", replay: { status: "untested" }, response: { success: [] } });
  expect(remove.dependsOn).toEqual([{ field: "path.segmentId", actionId: list.id }]);

  const everything = JSON.stringify([actions, events, seenByModel]);
  expect(everything).not.toContain(SECRET);
  expect(everything).not.toContain("csrf-token-987654");
  expect(seenByModel.join("\n")).not.toContain("[older view removed]");

  // The executor only talks HTTPS, so the test maps the call to local HTTP.
  const local: typeof fetch = (url, init) => fetch(String(url).replace("https:", "http:"), init);
  const secure = { ...create, request: { ...create.request, baseUrl: create.request.baseUrl.replace("http:", "https:") } };
  const result = await executeAction(secure, { body: { name: "Replayed", rules: [] } }, { product, fetch: local });
  expect(result).toMatchObject({ ok: true, status: 201 });
  expect(segments.map((s) => s.name)).toContain("Replayed");
}, 60_000);

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const reply = (content: unknown[], reason: string) =>
  ({ content, finishReason: { unified: reason, raw: reason }, usage, warnings: [] }) as never;
const call = (toolName: string, input: unknown) =>
  reply([{ type: "tool-call", toolCallId: String(Math.random()), toolName, input: JSON.stringify(input) }], "tool-calls");

async function waitFor(id: string) {
  while (getRun(id)!.status === "running") await new Promise((r) => setTimeout(r, 100));
}

it("keeps earlier screen views and caps a long view at 8000 characters", async () => {
  const seen: string[] = [];
  const model = new MockLanguageModelV3({
    doGenerate: async ({ prompt, responseFormat }) => {
      const text = JSON.stringify(prompt);
      seen.push(text);
      if (responseFormat?.type === "json") {
        const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number }[];
        return reply([{ type: "text", text: JSON.stringify({ actions: items.map(({ index }) => ({ index, useful: false, verb: "list", object: "item", title: "List items", description: "x", category: "Items", risk: "read", samePublicAction: null })) }) }], "stop");
      }
      return call("done", { note: "Looked" });
    },
  });
  const run = startDiscovery(product, { model, headless: true, limits: { paceMs: 0, maxScreens: 1 } });
  await waitFor(run.id);
  expect(getRun(run.id)!.status).toBe("completed");
  const home = seen.find((text) => text.includes("Home"))!;
  expect(home).toContain("[truncated]");
  expect((home.match(/x/g) ?? []).length).toBeLessThanOrEqual(8_000);
  expect(seen.join("\n")).not.toContain("[older view removed]");
}, 60_000);

it("stops a screen after 8 steps", async () => {
  let exploreCalls = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async ({ responseFormat }) => {
      if (responseFormat?.type === "json") {
        return reply([{ type: "text", text: JSON.stringify({ actions: [] }) }], "stop");
      }
      exploreCalls++;
      return call("press", { key: "Tab" });
    },
  });
  const run = startDiscovery(product, { model, headless: true, limits: { paceMs: 0, maxScreens: 1 } });
  await waitFor(run.id);
  expect(exploreCalls).toBe(8);
}, 60_000);

it("sends Anthropic cache control and low effort on exploration and naming", async () => {
  const model = new MockLanguageModelV3({
    provider: "anthropic.messages",
    doGenerate: async ({ prompt, responseFormat }) => {
      if (responseFormat?.type === "json") {
        const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number; call: string }[];
        const actions = items.map(({ index, call: path }) => ({
          index, useful: true, verb: path.startsWith("GET") ? "list" : "create", object: "segment",
          title: "Name segment", description: "x", category: "Segments", risk: "read", samePublicAction: null,
        }));
        return reply([{ type: "text", text: JSON.stringify({ actions }) }], "stop");
      }
      return call("done", { note: "Looked" });
    },
  });
  const run = startDiscovery(product, { model, headless: true, limits: { paceMs: 0 } });
  await waitFor(run.id);
  expect(getRun(run.id)!.status).toBe("completed");
  expect(model.doGenerateCalls.length).toBeGreaterThan(1);
  for (const request of model.doGenerateCalls) {
    expect(request.providerOptions).toMatchObject({ anthropic: { effort: "low" } });
    const system = request.prompt.find((message) => message.role === "system");
    expect(system?.providerOptions).toMatchObject({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect(request.prompt.at(-1)?.providerOptions).toMatchObject({ anthropic: { cacheControl: { type: "ephemeral" } } });
  }
}, 60_000);

it("does not name another batch after the token budget is spent", async () => {
  let namingCalls = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async ({ prompt, responseFormat }) => {
      if (responseFormat?.type === "json") {
        namingCalls++;
        const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number }[];
        return reply([{ type: "text", text: JSON.stringify({ actions: items.map(({ index }) => ({ index, useful: true, verb: "list", object: "segment", title: "List segments", description: "x", category: "Segments", risk: "read", samePublicAction: null })) }) }], "stop");
      }
      const text = JSON.stringify(prompt);
      if (!text.includes("Segment name")) return call("done", { note: "Nothing here" });
      return call("done", { note: "Looked" });
    },
  });
  const run = startDiscovery(product, { model, headless: true, limits: { paceMs: 0, maxTokens: 20 } });
  await waitFor(run.id);
  expect(namingCalls).toBe(0);
  expect(getRun(run.id)!.stats.tokens).toBeGreaterThanOrEqual(20);
}, 60_000);
