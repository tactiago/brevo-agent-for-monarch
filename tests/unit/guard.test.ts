import { describe, expect, it } from "vitest";
import { DiscoveryGuard } from "../../src/server/discovery/explorer/guard.ts";
import { inferSchema, safeExample, templatePath } from "../../src/server/discovery/normalize/shape.ts";
import { brevo } from "../../src/server/products/brevo.ts";

const M = "agent-test-abc123";
const APP = "https://app.brevo.com";
const guard = () => new DiscoveryGuard(brevo, M);
const req = (method: string, path: string, body?: unknown) => ({
  method, url: path.startsWith("http") ? path : APP + path, body: body === undefined ? null : JSON.stringify(body),
});

describe("discovery guard", () => {
  it.each([
    ["delete", req("DELETE", "/api/lists/1")],
    ["delete by POST", req("POST", "/api/lists/delete", { name: M })],
    ["send", req("POST", "/api/campaigns/send-now", { name: M })],
    ["invite", req("POST", "/api/users/invite", { name: M })],
    ["checkout", req("POST", "/billing/checkout", { name: M })],
    ["permissions", req("PUT", "/api/users/permissions", { name: M })],
    ["unmarked create", req("POST", "/api/segments", { name: "VIP" })],
    ["edit of a real item", req("PUT", "/api/segments/42", { name: M })],
    ["edit of a real item by body ID", req("POST", "/api/segments/save", { id: 42, name: M })],
    ["GraphQL delete", req("POST", "/graphql", { operationName: "deleteSegment", query: "mutation deleteSegment { x }", variables: { name: M } })],
    ["unmarked GraphQL mutation", req("POST", "/graphql", { query: "mutation createSegment { x }" })],
    ["sign out", req("GET", "/logout")],
    ["third-party write", req("POST", "https://api.stripe.com/v1/tokens", { name: M })],
    ["look-alike host", req("POST", "https://brevo.com.evil.example/segments", { name: M })],
  ])("blocks %s", (_, request) => expect(guard().check(request).allow).toBe(false));

  it.each([
    ["read", req("GET", "/api/segments")],
    ["marked create", req("POST", "/api/segments", { name: `${M} one` })],
    ["search by POST", req("POST", "/api/contacts/search", { q: "x" })],
    ["GraphQL query", req("POST", "/graphql", { query: "query segments { x }" })],
    ["asset", req("GET", "https://cdn.example.net/a.js")],
  ])("allows %s", (_, request) => expect(guard().check(request).allow).toBe(true));

  it("allows edits only on items this run created", () => {
    const g = guard();
    const create = req("POST", "/api/segments", { name: M, listId: 77 });
    g.learn(create, 201, { data: { id: 501, listId: 77, ownerId: 9, owner: { id: 9 } } });
    expect(g.check(req("PUT", "/api/segments/501", { name: "x" })).allow).toBe(true);
    for (const id of [77, 9, 502]) expect(g.check(req("PUT", `/api/segments/${id}`, { name: M })).allow).toBe(false);
    expect(g.check(req("DELETE", "/api/segments/501")).allow).toBe(false);
  });

  it("does not learn from failed or blocked writes", () => {
    const g = guard();
    g.learn(req("POST", "/api/segments", { name: M }), 400, { id: 501 });
    g.learn(req("POST", "/api/segments", { name: "VIP" }), 201, { id: 502 });
    expect(g.owns("501", "segments") || g.owns("502", "segments")).toBe(false);
  });

  it("does not confuse two kinds of item that share a number", () => {
    const g = guard();
    g.learn(req("POST", "/api/contacts/lists", { name: M }), 201, { id: 7 });
    expect(g.check(req("PUT", "/api/contacts/lists/7", { name: "x" })).allow).toBe(true);
    expect(g.check(req("PUT", "/api/contacts/7", { name: M })).allow).toBe(false);
    expect(g.check(req("POST", "/api/folders/save", { id: 7, name: M })).allow).toBe(false);
    g.learn(req("POST", "/api/landing-pages/create", { name: M }), 201, { landingPageId: 8 });
    expect(g.check(req("PUT", "/api/landing-pages/8", {})).allow).toBe(true);
  });
});

describe("shapes", () => {
  it("templates IDs but keeps versions and words", () => {
    expect(templatePath("/api/v3/lists/42/contacts/a@b.co").template).toBe("/api/v3/lists/{listId}/contacts/{contactId}");
    expect(templatePath("/landing-pages/64b7f0c2a1b2c3d4e5f60718").template).toBe("/landing-pages/{landingPageId}");
    expect(templatePath("/transactional-email-templates").template).toBe("/transactional-email-templates");
  });
  it("infers a schema without copying values", () => {
    const schema = inferSchema([{ name: "Ana", n: 1 }, { name: null, n: 2, extra: ["x"] }]);
    expect(schema).toMatchObject({
      type: "object", required: ["name", "n"],
      properties: { name: { type: ["string", "null"] }, extra: { items: { type: "string" } } },
    });
    expect(JSON.stringify(schema)).not.toContain("Ana");
  });
  it("makes examples safe to commit", () => {
    expect(safeExample({ id: 123, listIds: [4, 5], email: "joe@corp.com", csrfToken: "abc", name: M }))
      .toEqual({ id: "<id>", listIds: ["<listIds>", "<listIds>"], email: "[EMAIL]", csrfToken: "[REDACTED]", name: M });
  });
});
