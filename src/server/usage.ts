import { db } from "./db.ts";

export type TokenCounts = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  total: number;
};

export type ModelUsage = TokenCounts & { model: string; runs: number };

export type TraceRow = {
  id: string;
  at: string;
  model: string | null;
  durationMs: number | null;
  finishReason: string | null;
  threadId: string | null;
  threadTitle: string | null;
  tokens: TokenCounts;
  steps: string[];
};

export type UsageReport = {
  totals: TokenCounts & { runs: number };
  byModel: ModelUsage[];
  discovery: { runs: number; tokens: number };
  traces: TraceRow[];
};

const empty = (): TokenCounts => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, total: 0 });

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function parseJson(text: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function tokensOf(raw: unknown): TokenCounts {
  if (!raw || typeof raw !== "object") return empty();
  const usage = raw as Record<string, unknown>;
  const inputDetails = usage.inputTokenDetails && typeof usage.inputTokenDetails === "object" ? (usage.inputTokenDetails as Record<string, unknown>) : {};
  const outputDetails = usage.outputTokenDetails && typeof usage.outputTokenDetails === "object" ? (usage.outputTokenDetails as Record<string, unknown>) : {};
  const input = num(usage.inputTokens);
  const output = num(usage.outputTokens);
  return {
    input,
    output,
    cacheRead: num(inputDetails.cacheReadTokens) || num(usage.cachedInputTokens),
    cacheWrite: num(inputDetails.cacheWriteTokens),
    reasoning: num(outputDetails.reasoningTokens) || num(usage.reasoningTokens),
    total: num(usage.totalTokens) || input + output,
  };
}

function add(into: TokenCounts, extra: TokenCounts): void {
  into.input += extra.input;
  into.output += extra.output;
  into.cacheRead += extra.cacheRead;
  into.cacheWrite += extra.cacheWrite;
  into.reasoning += extra.reasoning;
  into.total += extra.total;
}

function stepsOf(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const steps = (raw as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step) => {
    if (!step || typeof step !== "object") return [];
    const tools = (step as { tools?: unknown }).tools;
    if (!Array.isArray(tools)) return [];
    return tools.flatMap((tool) => (tool && typeof tool === "object" && typeof (tool as { name?: unknown }).name === "string" ? [(tool as { name: string }).name] : []));
  });
}

/** Token use stored on this computer. Discovery is counted apart from chat traces. */
export function usageReport(): UsageReport {
  const titles = new Map(
    db()
      .prepare("SELECT id, title FROM threads")
      .all()
      .map((row) => [String(row.id), String(row.title)]),
  );
  const traces = db()
    .prepare("SELECT id, model, usage, duration_ms, detail, at FROM traces ORDER BY at DESC")
    .all()
    .map((row) => {
      const detail = parseJson(row.detail == null ? null : String(row.detail));
      const threadId = detail && typeof detail === "object" && typeof (detail as { threadId?: unknown }).threadId === "string" ? (detail as { threadId: string }).threadId : null;
      return {
        id: String(row.id),
        at: String(row.at),
        model: row.model == null ? null : String(row.model),
        durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
        finishReason: detail && typeof detail === "object" && typeof (detail as { finishReason?: unknown }).finishReason === "string" ? (detail as { finishReason: string }).finishReason : null,
        threadId,
        threadTitle: threadId ? (titles.get(threadId) ?? null) : null,
        tokens: tokensOf(parseJson(row.usage == null ? null : String(row.usage))),
        steps: stepsOf(detail),
      };
    });

  const totals = { runs: traces.length, ...empty() };
  const models = new Map<string, ModelUsage>();
  for (const trace of traces) {
    add(totals, trace.tokens);
    const model = trace.model ?? "unknown";
    const current = models.get(model) ?? { model, runs: 0, ...empty() };
    current.runs += 1;
    add(current, trace.tokens);
    models.set(model, current);
  }

  const discoveryRows = db().prepare("SELECT stats FROM runs").all();
  const discovery = {
    runs: discoveryRows.length,
    tokens: discoveryRows.reduce((sum, row) => {
      const stats = parseJson(String(row.stats));
      return sum + (stats && typeof stats === "object" ? num((stats as { tokens?: unknown }).tokens) : 0);
    }, 0),
  };

  return {
    totals,
    byModel: [...models.values()].sort((a, b) => b.total - a.total || a.model.localeCompare(b.model)),
    discovery,
    traces,
  };
}
