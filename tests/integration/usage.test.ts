import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";

process.env.BREVO_AGENT_DATA_DIR = mkdtempSync(join(tmpdir(), "brevo-usage-"));

const { closeDb, db } = await import("../../src/server/db.ts");
const { usageReport } = await import("../../src/server/usage.ts");

afterAll(() => closeDb());

const usage = (input: number, output: number, cache: number, reasoning: number) =>
  JSON.stringify({
    inputTokens: input,
    inputTokenDetails: { noCacheTokens: input - cache, cacheReadTokens: cache, cacheWriteTokens: 0 },
    outputTokens: output,
    outputTokenDetails: { textTokens: output - reasoning, reasoningTokens: reasoning },
    totalTokens: input + output,
    reasoningTokens: reasoning,
    cachedInputTokens: cache,
  });

it("returns zeros when nothing has run", () => {
  expect(usageReport()).toEqual({
    totals: { runs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, total: 0 },
    byModel: [],
    discovery: { runs: 0, tokens: 0 },
    traces: [],
  });
});

it("adds chat tokens by model and keeps discovery apart", () => {
  db()
    .prepare("INSERT INTO threads(id, title, kind, messages, created_at, updated_at) VALUES (?, ?, 'chat', '[]', ?, ?)")
    .run("chat-1", "Contact lists", "2026-12-23T16:00:00.000Z", "2026-12-23T16:00:00.000Z");
  db()
    .prepare("INSERT INTO traces(id, name, model, usage, duration_ms, detail, at) VALUES (?, 'agent.run', ?, ?, ?, ?, ?)")
    .run(
      "t1",
      "claude-sonnet-5-6",
      usage(100, 20, 40, 5),
      1200,
      JSON.stringify({
        threadId: "chat-1",
        finishReason: "stop",
        steps: [{ tools: [{ name: "search_catalog", target: "lists" }] }, { tools: [] }],
      }),
      "2026-12-23T16:01:00.000Z",
    );
  db()
    .prepare("INSERT INTO traces(id, name, model, usage, duration_ms, detail, at) VALUES (?, 'agent.run', ?, ?, ?, ?, ?)")
    .run(
      "t2",
      "claude-sonnet-5-6",
      usage(50, 10, 0, 0),
      800,
      JSON.stringify({ threadId: "gone", finishReason: "stop", steps: [{ tools: [{ name: "get_action", target: "contacts.get_lists" }] }] }),
      "2026-12-23T16:02:00.000Z",
    );
  db()
    .prepare("INSERT INTO traces(id, name, model, usage, duration_ms, detail, at) VALUES (?, 'agent.run', ?, ?, ?, ?, ?)")
    .run("t3", "gpt-test", "{not json", 100, "{bad", "2026-12-23T16:03:00.000Z");
  db()
    .prepare("INSERT INTO runs(id, product, status, stats, started_at, ended_at) VALUES (?, 'brevo', 'completed', ?, ?, ?)")
    .run("run-1", JSON.stringify({ publicActions: 1, privateActions: 0, screens: 1, blocked: 0, tokens: 9000 }), "2026-12-23T15:00:00.000Z", "2026-12-23T15:10:00.000Z");

  const report = usageReport();
  expect(report.totals).toEqual({ runs: 3, input: 150, output: 30, cacheRead: 40, cacheWrite: 0, reasoning: 5, total: 180 });
  expect(report.byModel).toEqual([
    { model: "claude-sonnet-5-6", runs: 2, input: 150, output: 30, cacheRead: 40, cacheWrite: 0, reasoning: 5, total: 180 },
    { model: "gpt-test", runs: 1, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, total: 0 },
  ]);
  expect(report.discovery).toEqual({ runs: 1, tokens: 9000 });
  expect(report.traces.map((row) => row.id)).toEqual(["t3", "t2", "t1"]);
  expect(report.traces[2]).toMatchObject({
    threadId: "chat-1",
    threadTitle: "Contact lists",
    finishReason: "stop",
    durationMs: 1200,
    tokens: { input: 100, output: 20, cacheRead: 40, reasoning: 5, total: 120 },
    steps: ["search_catalog"],
  });
  expect(report.traces[1]).toMatchObject({ threadId: "gone", threadTitle: null, steps: ["get_action"] });
  expect(report.traces[0]).toMatchObject({ model: "gpt-test", tokens: { total: 0 }, steps: [], finishReason: null });
});
