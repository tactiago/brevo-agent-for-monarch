import type { LanguageModel } from "ai";
import { parse } from "yaml";
import type { ProductSession } from "../agent/executor.ts";
import { currentModel } from "../agent/run.ts";
import { listActions, searchActions, upsertActions } from "../catalog/store.ts";
import { createModel } from "../llm/providers.ts";
import type { ProductProfile } from "../products/types.ts";
import { readSecret } from "../vault/vault.ts";
import type { Exchange } from "./capture/recorder.ts";
import { DEFAULT_LIMITS, explore, type Limits } from "./explorer/explore.ts";
import { buildDrafts } from "./normalize/build-actions.ts";
import { describeDrafts } from "./normalize/describe.ts";
import { importOpenApi, linkDependencies } from "./public/import-openapi.ts";
import { closeOrphanRuns, DiscoveryRun } from "./runs.ts";
import { isSpendLimit, SPEND_LIMIT_MESSAGE } from "../../lib/llm-errors.ts";
import { launchBrowser, openSignedIn, saveSession } from "./session.ts";

const active = globalThis as unknown as { __discovery?: DiscoveryRun | null; __discoveryEnd?: Promise<void> };

export class BusyError extends Error {}

export function stopDiscovery(id: string): boolean {
  if (active.__discovery?.id !== id) return false;
  active.__discovery.controller.abort();
  return true;
}

/** Ends the current run without saving what it found, and waits until it is over. */
export async function discardDiscovery(): Promise<void> {
  active.__discovery?.discard.abort();
  active.__discovery?.controller.abort();
  await active.__discoveryEnd;
}

/** After a restart nothing is running, whatever the database says. */
export const closeDeadRuns = () => closeOrphanRuns(active.__discovery?.id ?? null);

/** Starts a run in the background and returns its ID right away. */
export function startDiscovery(
  product: ProductProfile,
  options: { limits?: Partial<Limits>; model?: LanguageModel; headless?: boolean; scope?: "all" | "public" } = {},
): DiscoveryRun {
  if (active.__discovery) throw new BusyError("A discovery run is already in progress.");
  closeDeadRuns();
  const run = new DiscoveryRun(product.id);
  active.__discovery = run;
  active.__discoveryEnd = work(run, product, options)
    .catch((error: Error) => {
      const message = friendly(error);
      run.event("error", message);
      run.finish("failed", message);
    })
    .finally(() => {
      active.__discovery = null;
    });
  return run;
}

function friendly(error: Error & { statusCode?: number; responseBody?: string }): string {
  if (error.statusCode && isSpendLimit(`${error.message} ${error.responseBody ?? ""}`)) return SPEND_LIMIT_MESSAGE;
  if (error.statusCode === 401 || error.statusCode === 403) return "The LLM provider rejected the key. It may have expired. Replace it in Vault.";
  if (error.statusCode === 402 || /credit|quota/i.test(error.message)) return "The LLM account is out of credit.";
  if (error.statusCode === 429) return "The LLM provider is rate limiting this key. Try again in a few minutes.";
  return error.message.split("\n")[0]!.slice(0, 300);
}

async function work(
  run: DiscoveryRun,
  product: ProductProfile,
  options: { limits?: Partial<Limits>; model?: LanguageModel; headless?: boolean; scope?: "all" | "public" },
): Promise<void> {
  if (product.openApiUrl) run.event("phase", "Reading the official API documentation");
  if (product.openApiUrl) try {
    run.stats.publicActions = await discoverPublic(product, run.discard.signal);
    run.event("action", `${run.stats.publicActions} public actions in the catalog`, { found: run.stats.publicActions });
  } catch (error) {
    run.stats.publicActions = listActions(product.id).filter((a) => a.visibility === "public").length;
    run.event("note", `Kept the saved public actions: ${(error as Error).message.slice(0, 160)}`);
  }

  run.discard.signal.throwIfAborted();
  const raw = readSecret("product_session");
  if (options.scope === "public" || !raw) {
    if (!raw && options.scope !== "public") {
      run.event("note", `Private actions were skipped because you are not signed in to ${product.name}.`);
    }
    return finish(run, "completed", "Public actions are ready.");
  }

  const session = JSON.parse(raw) as ProductSession;
  const model = options.model ?? (() => { const c = currentModel(); return createModel(c.provider, c.model, c.apiKey); })();
  run.event("phase", `Exploring ${product.name} while signed in`);
  // Visible by default: Brevo dropped a signed-in session opened in a background browser.
  const browser = await launchBrowser(options.headless ?? false);
  run.discard.signal.addEventListener("abort", () => void browser.close().catch(() => undefined), { once: true });
  let exchanges: Exchange[] = [];
  let stopReason = "";
  try {
    const context = await openSignedIn(browser, session);
    ({ exchanges, stopReason } = await explore({ context, product, model, run, limits: options.limits }));
    run.discard.signal.throwIfAborted();
    // Products renew cookies as people browse, so the older copy could stop working.
    if (!/session expired/.test(stopReason) && readSecret("product_session") === raw) await saveSession(context, product, session.headers, session.browser);
  } finally {
    await browser.close().catch(() => undefined);
  }
  run.event("note", stopReason);

  run.event("phase", "Turning recorded traffic into actions");
  const drafts = buildDrafts(exchanges, {
    product: product.id,
    session,
    publicActions: listActions(product.id).filter((a) => a.visibility === "public"),
    evidenceRef: `run:${run.id}`,
  });
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const found = await describeDrafts(drafts, {
    model,
    similarPublic: (text) => searchActions(text, { product: product.id, visibility: "public", limit: 5 }),
    onUsage: (tokens) => { run.stats.tokens += tokens; },
    abortSignal: run.discard.signal,
    maxTokens: limits.maxTokens,
    tokensUsed: () => run.stats.tokens,
  });
  run.discard.signal.throwIfAborted();
  if (run.stats.tokens >= limits.maxTokens && !/token budget/.test(stopReason)) {
    stopReason = "Reached the token budget.";
    run.event("note", stopReason);
  }
  const merged = mergeWithKnown(found);
  upsertActions(merged);
  run.stats.privateActions = merged.length;
  run.event("action", `${merged.length} private actions in the catalog`, { found: merged.length });
  finish(run, run.controller.signal.aborted ? "stopped" : "completed", stopReason);
}

function finish(run: DiscoveryRun, status: "completed" | "stopped", message: string): void {
  run.event("done", message);
  run.finish(status);
}

/** A second run must update an action, not duplicate it under a new name. */
export function mergeWithKnown(found: ReturnType<typeof listActions>): ReturnType<typeof listActions> {
  const keyOf = (a: (typeof found)[number]) => {
    const query = (a.request.examples[0] as { body?: { operationName?: string } } | undefined)?.body?.operationName ?? "";
    return `${a.request.method} ${a.request.baseUrl}${a.request.path.replace(/\{[^}]+\}/g, "{}")}#${query}`;
  };
  const known = listActions().filter((a) => a.access === "session");
  const byKey = new Map(known.map((a) => [keyOf(a), a]));
  const taken = new Set(known.map((a) => a.id));
  const renamed = new Map<string, string>();
  const result = found.map((action) => {
    const old = byKey.get(keyOf(action));
    if (old) {
      renamed.set(action.id, old.id);
      const same = JSON.stringify(old.request.inputSchema) === JSON.stringify(action.request.inputSchema);
      return { ...action, id: old.id, replay: same ? old.replay : action.replay };
    }
    let id = action.id;
    for (let n = 2; taken.has(id); n++) id = `${action.id}_${n}`;
    taken.add(id);
    renamed.set(action.id, id);
    return { ...action, id };
  });
  return result.map((action) => ({
    ...action,
    dependsOn: action.dependsOn.map((d) => ({ ...d, actionId: renamed.get(d.actionId) ?? d.actionId })),
    verifyWith: action.verifyWith ? (renamed.get(action.verifyWith) ?? action.verifyWith) : null,
  }));
}

async function discoverPublic(product: ProductProfile, discard: AbortSignal): Promise<number> {
  if (!product.openApiUrl) throw new Error("This product has no known OpenAPI document.");
  const response = await fetch(product.openApiUrl, { signal: AbortSignal.any([discard, AbortSignal.timeout(60_000)]) });
  if (!response.ok) throw new Error(`The API document answered ${response.status}.`);
  const imported = importOpenApi(parse(await response.text()), { product: product.id, sourceUrl: product.openApiUrl });
  linkDependencies(imported);
  const known = new Map(listActions().map((a) => [a.id, a]));
  upsertActions(imported.map((a) => ({ ...a, replay: known.get(a.id)?.replay ?? a.replay })));
  return imported.length;
}
