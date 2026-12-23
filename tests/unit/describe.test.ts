import { MockLanguageModelV3 } from "ai/test";
import { expect, it } from "vitest";
import type { CatalogAction } from "../../src/server/catalog/schema.ts";
import type { Draft } from "../../src/server/discovery/normalize/build-actions.ts";
import { describeDrafts } from "../../src/server/discovery/normalize/describe.ts";

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };

function draft(n: number): Draft {
  const action: CatalogAction = {
    id: `private.item_${n}`,
    product: "fake",
    title: `GET /items/${n}`,
    description: "",
    category: "Uncategorized",
    visibility: "private",
    access: "session",
    risk: "read",
    deprecated: false,
    request: {
      method: "GET",
      baseUrl: "https://example.test",
      path: `/items/${n}`,
      contentType: null,
      inputSchema: { type: "object", properties: {} },
      fixedHeaders: {},
      sessionHeaders: {},
      examples: [],
    },
    response: { success: [], errors: [] },
    dependsOn: [],
    verifyWith: null,
    evidence: [{ source: "capture", ref: "run:test" }],
    replay: { status: "untested", at: null, ref: null, note: null },
  };
  return { key: `GET /items/${n}`, action, screens: ["Items"], triggers: ["Open"], blocked: null };
}

it("stops naming when the token budget is already spent", async () => {
  let calls = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async ({ prompt }) => {
      calls++;
      const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number }[];
      return {
        content: [{ type: "text", text: JSON.stringify({ actions: items.map(({ index }) => ({ index, useful: true, verb: "list", object: "item", title: "List items", description: "x", category: "Items", risk: "read", samePublicAction: null })) }) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      } as never;
    },
  });
  let tokens = 100;
  await describeDrafts(Array.from({ length: 13 }, (_, i) => draft(i + 1)), {
    model,
    similarPublic: () => [],
    maxTokens: 100,
    tokensUsed: () => tokens,
    onUsage: (n) => { tokens += n; },
  });
  expect(calls).toBe(0);
});

it("does not start the next naming batch after the budget is spent", async () => {
  let calls = 0;
  const model = new MockLanguageModelV3({
    doGenerate: async ({ prompt }) => {
      calls++;
      const items = JSON.parse((prompt.at(-1)!.content as { text: string }[])[0]!.text) as { index: number }[];
      return {
        content: [{ type: "text", text: JSON.stringify({ actions: items.map(({ index }) => ({ index, useful: true, verb: "list", object: "item", title: "List items", description: "x", category: "Items", risk: "read", samePublicAction: null })) }) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      } as never;
    },
  });
  let tokens = 0;
  const named = await describeDrafts(Array.from({ length: 13 }, (_, i) => draft(i + 1)), {
    model,
    similarPublic: () => [],
    maxTokens: 10,
    tokensUsed: () => tokens,
    onUsage: (n) => { tokens += n; },
  });
  expect(calls).toBe(1);
  expect(named.length).toBeGreaterThan(0);
});
