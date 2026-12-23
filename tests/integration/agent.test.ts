import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-agent-"));

const { closeDb, db } = await import("../../src/server/db.ts");
const { saveSecret, readSecret, secretStatus } = await import("../../src/server/vault/vault.ts");
const { listActions, searchActions, getAction, upsertActions } = await import("../../src/server/catalog/store.ts");
const { buildUrl, cookieHeader, executeAction, missingFields } = await import("../../src/server/agent/executor.ts");
const { createTools } = await import("../../src/server/agent/tools.ts");
const { askPerson, decideConfirmation, pendingConfirmations } = await import("../../src/server/agent/confirmations.ts");
const { detectProvider, rankModels } = await import("../../src/server/llm/providers.ts");
const { brevo } = await import("../../src/server/products/brevo.ts");

const KEY = "xkeysib-" + "a".repeat(64) + "-abcdefghijklmnop";
const options = { toolCallId: "t", messages: [] } as never;
type Call = { url: string; init: RequestInit };

function fakeFetch(calls: Call[], status = 200, body: unknown = { ok: true }) {
  return (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

beforeAll(() => saveSecret("product_api_key", KEY, { account: "test" }));
afterAll(() => {
  closeDb();
  rmSync(process.env.BREVO_AGENT_DATA_DIR!, { recursive: true, force: true });
});

describe("vault", () => {
  it("round-trips without writing the value to disk", () => {
    expect(readSecret("product_api_key")).toBe(KEY);
    db().exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(join(process.env.BREVO_AGENT_DATA_DIR!, "app.db")).includes(KEY)).toBe(false);
    expect(JSON.stringify(secretStatus("product_api_key"))).not.toContain("xkeysib");
  });
});

describe("LLM keys", () => {
  it.each([["sk-ant-api03-x", "anthropic"], ["sk-proj-x", "openai"], ["AIzaSyx", "google"], ["AQ.x", "google"]])(
    "%s is %s", (key, provider) => expect(detectProvider(key)).toBe(provider));
  it("explains a Brevo key pasted in the wrong field", () =>
    expect(() => detectProvider(KEY)).toThrow(/Brevo key/));
  it("prefers the balanced tier and the newest model", () => {
    expect(rankModels("anthropic", [
      { id: "claude-opus-9", created_at: "2026-10-01" },
      { id: "claude-sonnet-1", created_at: "2025-01-01" },
      { id: "claude-sonnet-2", created_at: "2026-01-01" },
    ])).toEqual(["claude-sonnet-2", "claude-sonnet-1", "claude-opus-9"]);
  });
});

describe("catalog search", () => {
  it("seeds the versioned catalog", () => expect(listActions().length).toBeGreaterThanOrEqual(326));
  it.each([
    ["create contact", "POST", "/contacts"],
    ["create a contact list", "POST", "/contacts/lists"],
    ["list segments", "GET", "/contacts/segments"],
    ["get account information", "GET", "/account"],
    ["create email campaign", "POST", "/emailCampaigns"],
    ["delete a contact", "DELETE", "/contacts/{identifier}"],
    ["send transactional email", "POST", "/smtp/email"],
    ["create webhook", "POST", "/webhooks"],
  ])("%s", (query, method, path) => {
    const top = searchActions(query, { limit: 5 }).map((a) => `${a.request.method} ${a.request.path}`);
    expect(top).toContain(`${method} ${path}`);
  });
});

const find = (method: string, path: string) =>
  listActions().find((a) => a.request.method === method && a.request.path === path)!;

describe("executor", () => {
  it("sends the key only in its header and never returns it", async () => {
    const calls: Call[] = [];
    const result = await executeAction(find("GET", "/account"), {}, {
      product: brevo, fetch: fakeFetch(calls, 200, { email: "me@example.com", apiKey: KEY, note: `key ${KEY}` }),
    });
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/account");
    expect((calls[0]!.init.headers as Record<string, string>)["api-key"]).toBe(KEY);
    expect(calls[0]!.init.redirect).toBe("manual");
    expect(JSON.stringify(result)).not.toContain("xkeysib");
    const saved = db().prepare("SELECT request, response FROM executions").all();
    expect(JSON.stringify(saved)).not.toContain("xkeysib");
  });

  it("refuses to send credentials to another host", async () => {
    const action = structuredClone(find("GET", "/account"));
    for (const baseUrl of ["https://evil.example", "https://brevo.com.evil.example", "http://api.brevo.com"]) {
      action.request.baseUrl = baseUrl;
      const calls: Call[] = [];
      await expect(executeAction(action, {}, { product: brevo, fetch: fakeFetch(calls) })).rejects.toThrow();
      expect(calls).toHaveLength(0);
    }
  });

  it("encodes path values and blocks traversal", () => {
    const action = find("DELETE", "/contacts/{identifier}");
    expect(buildUrl(action, { path: { identifier: "a/b?c" } }).pathname).toBe("/v3/contacts/a%2Fb%3Fc");
    expect(() => buildUrl(action, { path: { identifier: ".." } })).toThrow();
    expect(missingFields(action, {})).toEqual(["path.identifier"]);
  });

  it("matches cookies by host, path and expiry", () => {
    const base = { path: "/", expires: -1, secure: true };
    const session = { origins: [], headers: {}, cookies: [
      { ...base, name: "a", value: "1", domain: ".brevo.com" },
      { ...base, name: "b", value: "2", domain: "app.brevo.com" },
      { ...base, name: "c", value: "3", domain: ".brevo.com", expires: 1 },
      { ...base, name: "d", value: "4", domain: ".brevo.com", path: "/other" },
    ] };
    expect(cookieHeader(session, new URL("https://app.brevo.com/x"))).toBe("a=1; b=2");
    expect(cookieHeader(session, new URL("https://notbrevo.com/x"))).toBe("");
  });

  it("runs a session action with injected headers and spots a login page", async () => {
    const action = structuredClone(find("GET", "/account"));
    Object.assign(action, { id: "test.private_read", access: "session", visibility: "private" });
    action.request.baseUrl = "https://app.brevo.com";
    action.request.sessionHeaders = { "x-csrf": "cookie:csrf" };
    saveSecret("product_session", JSON.stringify({ origins: [], headers: {}, cookies: [
      { name: "csrf", value: "tok%3D", domain: ".brevo.com", path: "/", expires: -1, secure: true }] }));
    const calls: Call[] = [];
    const result = await executeAction(action, {}, { product: brevo, fetch: fakeFetch(calls, 200, "<html>Login</html>") });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers).toMatchObject({ "x-csrf": "tok=", cookie: "csrf=tok%3D" });
    expect(headers["api-key"]).toBeUndefined();
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/Sign in again/) });
  });

  const signedInRead = () => {
    const action = structuredClone(find("GET", "/account"));
    Object.assign(action, { id: "test.private_read", access: "session", visibility: "private" });
    action.request.baseUrl = "https://app.brevo.com";
    return action;
  };
  const signIn = () => saveSecret("product_session", JSON.stringify({
    origins: [], headers: {}, browser: { "user-agent": "Chrome of the person", "accept-language": "pt-BR" },
    cookies: [{ name: "auth", value: "secret", domain: ".brevo.com", path: "/", expires: -1, secure: true }],
  }));

  it("uses the session as the browser that signed in, because Brevo ends it otherwise", async () => {
    signIn();
    const calls: Call[] = [];
    await executeAction(signedInRead(), {}, { product: brevo, fetch: fakeFetch(calls) });
    expect(calls[0]!.init.headers).toMatchObject({ "user-agent": "Chrome of the person", "accept-language": "pt-BR" });
  });

  it("forgets a session the product ended, but not one that only lacks permission", async () => {
    signIn();
    const denied = await executeAction(signedInRead(), {}, { product: brevo, fetch: fakeFetch([], 403, { error: "forbidden" }) });
    expect(denied.error).toMatch(/answered 403/);
    expect(secretStatus("product_session").saved).toBe(true);
    const ended = await executeAction(signedInRead(), {}, { product: brevo, fetch: fakeFetch([], 403, { error: "auth_required", redirect: "https://login.brevo.com/?target=x" }) });
    expect(ended.error).toMatch(/sign-in has ended/);
    expect(secretStatus("product_session").saved).toBe(false);
  });

  it("accepts an empty required value, but not a missing one", () => {
    const action = signedInRead();
    action.request.inputSchema = { type: "object", required: [], properties: { query: { type: "object", properties: { folder_id: { type: "string" } }, required: ["folder_id"] } } };
    expect(missingFields(action, { query: { folder_id: "" } })).toEqual([]);
    expect(missingFields(action, {})).toEqual(["query.folder_id"]);
    expect(missingFields(find("DELETE", "/contacts/{identifier}"), { path: { identifier: "" } })).toEqual(["path.identifier"]);
  });
});

describe("agent tools", () => {
  const remove = () => find("DELETE", "/contacts/{identifier}").id;

  it("does not call the product when the person declines", async () => {
    const calls: Call[] = [];
    const tools = createTools({ product: brevo, threadId: "t1", approve: async () => false, fetch: fakeFetch(calls) });
    const result = await tools.execute_action.execute!({ actionId: remove(), path: { identifier: "1" } }, options);
    expect(result).toMatchObject({ ok: false, declined: true });
    expect(calls).toHaveLength(0);
  });

  it("waits for the person and runs exactly what was shown", async () => {
    const calls: Call[] = [];
    const tools = createTools({ product: brevo, threadId: "t2", approve: askPerson, fetch: fakeFetch(calls) });
    const running = tools.execute_action.execute!({ actionId: remove(), path: { identifier: "42" } }, options);
    await new Promise((r) => setTimeout(r, 50));
    const [pending] = pendingConfirmations("t2");
    expect(pending).toMatchObject({ actionId: remove(), input: { path: { identifier: "42" } } });
    expect(calls).toHaveLength(0);
    expect(decideConfirmation(pending!.id, true)).toBe(true);
    expect(decideConfirmation(pending!.id, false)).toBe(false);
    expect(await running).toMatchObject({ ok: true });
    expect(calls[0]!.url).toMatch(/contacts\/42$/);
  });

  it("runs reads and plain writes without asking, but asks for a scheduled send", async () => {
    let asked = 0;
    const tools = createTools({ product: brevo, threadId: "t3", approve: async () => (asked++, false), fetch: fakeFetch([]) });
    const run = (actionId: string, body?: unknown) => tools.execute_action.execute!({ actionId, body }, options);
    await run(find("GET", "/account").id);
    await run(find("POST", "/contacts").id, { email: "a@example.com" });
    expect(asked).toBe(0);
    await run(find("POST", "/emailCampaigns").id, { name: "x", sender: { id: 1 }, scheduledAt: "2027-01-01" });
    expect(asked).toBe(1);
  });

  it("finds a private action when search asks for both visibilities", async () => {
    upsertActions([{
      ...structuredClone(find("GET", "/account")),
      id: "tracking_settings.get_utm_settings_private",
      title: "Get UTM tracking settings",
      description: "Retrieves whether UTM tracking is enabled and each UTM parameter value.",
      category: "Tracking settings",
      visibility: "private",
      access: "session",
    }]);
    const tools = createTools({ product: brevo, threadId: "t-search", approve: async () => false });
    const result = await tools.search_catalog.execute!(
      { query: "UTM tracking settings", visibility: "both" },
      options,
    ) as { actions: { id: string }[] };
    expect(result.actions.map((action) => action.id)).toContain("tracking_settings.get_utm_settings_private");
  });

  it("keeps a private-only action out of a public search", async () => {
    upsertActions([{
      ...structuredClone(find("GET", "/account")),
      id: "tracking_settings.get_utm_settings_private",
      title: "Get UTM tracking settings",
      description: "Retrieves whether UTM tracking is enabled and each UTM parameter value.",
      category: "Tracking settings",
      visibility: "private",
      access: "session",
    }]);
    const tools = createTools({ product: brevo, threadId: "t-search-public", approve: async () => false });
    const result = await tools.search_catalog.execute!(
      { query: "UTM tracking settings", visibility: "public" },
      options,
    ) as { actions: { id: string }[] };
    expect(result.actions.map((action) => action.id)).not.toContain("tracking_settings.get_utm_settings_private");
  });

  it("includes a public-and-private action in a private search", async () => {
    upsertActions([{
      ...structuredClone(find("GET", "/account")),
      id: "account.get_account_shared",
      title: "Get shared account details",
      description: "Retrieves shared account details available with a key or a signed-in session.",
      visibility: "both",
    }]);
    const tools = createTools({ product: brevo, threadId: "t-search-private", approve: async () => false });
    const result = await tools.search_catalog.execute!(
      { query: "shared account details", visibility: "private" },
      options,
    ) as { actions: { id: string }[] };
    expect(result.actions.map((action) => action.id)).toContain("account.get_account_shared");
  });
});

it("rejects an invalid action and keeps the catalog intact", () => {
  const before = listActions().length;
  expect(() => upsertActions([{ ...getAction(find("GET", "/account").id)!, id: "Bad ID" }])).toThrow();
  expect(listActions().length).toBe(before);
});
