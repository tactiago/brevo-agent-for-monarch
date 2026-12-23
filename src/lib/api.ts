import useSWR from "swr";
import type { RunEventKind, RunStats, RunStatus } from "@/server/discovery/runs.ts";
import type { Risk } from "@/server/catalog/schema.ts";
import type { SecretStatus } from "@/server/vault/vault.ts";

export class ApiError extends Error {}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: init?.method ?? "GET",
      headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError("The app is not answering. Check that it is still running in your terminal.");
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new ApiError(data?.error ?? "Something went wrong. Try again.");
  return data as T;
}

const read = <T,>(path: string) => api<T>(path);

export type Run = {
  id: string;
  status: RunStatus;
  stats: RunStats;
  error: string | null;
  startedAt: string;
  endedAt: string | null;
};
export type RunEvent = { seq: number; kind: RunEventKind; message: string; data: { found?: number } | null; at: string };
export type AppState = {
  product: { id: string; name: string; appUrl: string; address: string; chosen: boolean; apiKey: { label: string; helpUrl: string; completePattern: string; help: string } | null };
  vault: { llm: SecretStatus; apiKey: SecretStatus; session: SecretStatus };
  model: string | null;
  signIn: { status: "idle" | "waiting" | "checking" | "failed" | "done"; error: string | null };
  catalog: { total: number; public: number; private: number; verified: number };
  latestRun: Run | null;
};
export type ActionSummary = {
  id: string;
  title: string;
  description: string;
  category: string;
  visibility: "public" | "private" | "both";
  access: "none" | "api_key" | "session";
  risk: Risk;
  deprecated: boolean;
  method: string;
  path: string;
  replay: "untested" | "passed" | "failed";
};
export type ThreadSummary = { id: string; title: string; kind: "chat" | "discovery"; updatedAt: string };
export type TokenCounts = { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number; total: number };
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
  byModel: (TokenCounts & { model: string; runs: number })[];
  discovery: { runs: number; tokens: number };
  traces: TraceRow[];
};

export const useAppState = (refreshInterval = 0) => useSWR<AppState>("/state", read, { refreshInterval });
export const useThreadList = () => useSWR<{ threads: ThreadSummary[] }>("/threads", read);
export const useCatalog = () => useSWR<{ actions: ActionSummary[] }>("/catalog", read);
export const useUsage = () => useSWR<UsageReport>("/usage", read, { refreshInterval: 5000 });

/** Documentation often carries markup that only makes sense on its own site. */
export const plain = (text: string) =>
  text.replace(/<[^>]+>/g, " ").replace(/[*_`#]+/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();

const ERASED = "brevo-agent-erased";
/** Tells the other open tabs, which would still show erased chats. */
export function announceErased(): void {
  const channel = new BroadcastChannel(ERASED);
  channel.postMessage(null);
  channel.close();
}
export function onErased(work: () => void): () => void {
  const channel = new BroadcastChannel(ERASED);
  channel.onmessage = work;
  return () => channel.close();
}
