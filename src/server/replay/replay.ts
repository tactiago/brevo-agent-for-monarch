import type { LanguageModel } from "ai";
import { randomUUID } from "node:crypto";
import { buildUrl, executeAction, type ActionInput } from "../agent/executor.ts";
import { runAgent } from "../agent/run.ts";
import type { CatalogAction } from "../catalog/schema.ts";
import { getAction, listActions, upsertActions } from "../catalog/store.ts";
import { db, now } from "../db.ts";
import { redactJson } from "../discovery/capture/redact.ts";
import { collectionOf, DiscoveryGuard, kindOf } from "../discovery/explorer/guard.ts";
import { isIdKey, safeExample } from "../discovery/normalize/shape.ts";
import type { ProductProfile } from "../products/types.ts";

export type ReplayRecord = {
  actionId: string;
  status: "untested" | "passed" | "failed";
  at: string;
  note: string;
  task: string;
  /** What the fresh agent did, in order. */
  steps: { action: string; status: number | null }[];
  request: unknown;
  responseStatus: number | null;
  check: { action: string; status: number | null; confirmed: boolean } | null;
  tokens: number;
};

type Execution = { action: string; input: ActionInput; status: number | null; ok: boolean; response: unknown };
type Schema = { properties?: Record<string, Schema>; enum?: unknown[]; maximum?: number };

/** References that only point at something and change nothing in it. */
const HARMLESS_REFERENCE = /sender|template|attribute|pipeline|stage|categor|owner|type/i;

const strings = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];

/** Existing records a body points at: IDs, and the emails of people. */
function references(value: unknown, key = "", parent = ""): { id: string; kind: string }[] {
  if (Array.isArray(value)) return value.flatMap((item) => references(item, key, parent));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => references(v, k, key));
  if (value === null || value === undefined || value === "" || value === 0 || HARMLESS_REFERENCE.test(`${parent} ${key}`)) return [];
  if (typeof value === "string" && /^[^\s@]+@[^\s@]+$/.test(value)) return [{ id: value, kind: "email" }];
  return isIdKey(key) ? [{ id: String(value), kind: kindOf(key) || kindOf(parent) }] : [];
}

/** Each {placeholder} with its value and the collection it belongs to. */
const pathItems = (action: CatalogAction, input: ActionInput) =>
  [...action.request.path.matchAll(/([^/{}]+)\/\{([^}]+)\}/g)].map(([, collection, name]) => ({ id: String(input.path?.[name!] ?? ""), kind: collection! }));

export type ReplayOptions = {
  model?: LanguageModel;
  fetch?: typeof fetch;
  /** Also run delete actions, only on items this session created. */
  clean?: boolean;
};

/** Runs actions one by one, each with an agent that has never seen the app. */
export class ReplaySession {
  readonly marker = `agent-test-${randomUUID().slice(0, 6)}`;
  private readonly guard: DiscoveryGuard;
  private readonly created: { action: string; id: string; kind: string; path: Record<string, unknown> }[] = [];
  private count = 0;
  private readonly product: ProductProfile;
  private readonly options: ReplayOptions;

  constructor(product: ProductProfile, options: ReplayOptions = {}) {
    this.product = product;
    this.options = options;
    this.guard = new DiscoveryGuard(product, this.marker);
  }

  get testItems() {
    return [...this.created];
  }

  /** Only reads, and writes that touch nothing but this session's test items. */
  private refuse = (action: CatalogAction, input: ActionInput): string | null => {
    if (action.risk === "read" && action.request.method === "GET") return null;
    if (isDelete(action) && this.options.clean) {
      if (input.body !== undefined || Object.keys(input.query ?? {}).length) return "Delete one test item by its ID, with nothing else.";
      const other = pathItems(action, input).find((item) => !this.guard.owns(item.id, item.kind));
      return other ? `${other.id} was not created in this test.` : null;
    }
    if (action.risk !== "write" && action.risk !== "read") return `${action.risk} actions are not part of this test.`;
    const verdict = this.guard.check({
      method: action.request.method, url: buildUrl(action, input).href, body: JSON.stringify(input.body ?? null),
    });
    if (!verdict.allow) return `${verdict.reason}. Use only names that start with ${this.marker} and items created in this test.`;
    if (verdict.reason === "read-style POST") return null;
    const foreign = [...pathItems(action, input), ...references(input.body)].find((item) => !this.guard.owns(item.id, item.kind));
    return foreign ? `${foreign.id} was not created in this test. Create a test item first and use its ID.` : null;
  };

  async replay(action: CatalogAction): Promise<ReplayRecord> {
    const name = `${this.marker}-${++this.count}`;
    const threadId = `replay-${randomUUID()}`;
    const task = this.task(action, name);
    const base = { actionId: action.id, at: now(), task };
    let tokens = 0;
    let problem = "";
    const existed = isDelete(action) ? await this.existing(action) : new Set<string>();
    try {
      const run = runAgent({
        product: this.product, threadId, maxSteps: 14, model: this.options.model, fetch: this.options.fetch,
        messages: [{ role: "user", content: task }],
        // Only a delete gets a yes, and only after `refuse` checked the item.
        approve: async ({ actionId }) => actionId === action.id && isDelete(action) && !!this.options.clean,
        guard: this.refuse,
        abortSignal: AbortSignal.timeout(180_000),
      });
      await run.consumeStream({ onError: (error) => { problem = (error as Error).message ?? String(error); } });
      tokens = (await run.totalUsage).totalTokens ?? 0;
    } catch (error) {
      problem ||= (error as Error).message;
    }

    const executions = history(threadId);
    for (const execution of executions) this.learn(execution);
    const target = executions.findLast((e) => e.action === action.id && e.ok) ?? executions.findLast((e) => e.action === action.id);
    const record: ReplayRecord = {
      ...base, status: "untested", note: "", tokens,
      steps: executions.map((e) => ({ action: e.action, status: e.status })),
      request: target ? safeExample(target.input) : null,
      responseStatus: target?.status ?? null, check: null,
    };
    // A provider problem says nothing about the action.
    if (!target && problem) throw new Error(problem);
    if (!target) return this.save(action, { ...record, note: "The agent did not run it. The account may lack the data it needs." });
    if (!target.ok) return this.save(action, { ...record, status: "failed", note: `${this.product.name} answered ${target.status ?? "nothing"}${reasonOf(target.response)}.` });

    record.check = isDelete(action) ? await this.gone(action, target, existed) : await this.confirm(action, target, name);
    return this.save(action, record.check?.confirmed
      ? { ...record, status: "passed", note: action.risk === "read"
          ? "A fresh agent ran it, and a second call outside the agent returned the same fields."
          : isDelete(action) ? "A fresh agent deleted a test item. A separate read found it before and got a 404 after."
          : "A fresh agent ran it, and a separate read outside the agent found the change." }
      : { ...record, note: "It ran without errors, but no separate read could confirm the effect." });
  }

  private task(action: CatalogAction, name: string): string {
    const items = this.created.slice(-12).map((item) => `- ${item.id} (from ${item.action})`).join("\n");
    return [
      `Please do this in ${this.product.name}: ${action.title}. Use the catalog action "${action.id}".`,
      action.risk === "read"
        ? "It only reads. If it needs an ID, get one from the account first."
        : isDelete(action) ? "This is a test. Delete exactly one item from the list below, and nothing else. If none fits, create a test item first. Its name must start with " + name + "."
        : `This is a test, so work only with test items. Give anything you create or rename the name ${name} (emails: ${name}@example.com). If it needs an existing item, use one from the list below or create one first.`,
      items ? `Test items that already exist:\n${items}` : "",
      "Run that action successfully once, then stop.",
    ].filter(Boolean).join("\n");
  }

  private learn({ action: id, input, status, response }: Execution): void {
    const action = listActions(this.product.id).find((a) => a.id === id);
    if (!action || !status) return;
    if (action.request.method === "DELETE" && status < 300) return this.forget(action, input);
    if (action.request.method !== "POST") return;
    const request = { method: "POST", url: buildUrl(action, input).href, body: JSON.stringify(input.body ?? null) };
    this.guard.learn(request, status, response);
    const own = createdId(response);
    const kind = kindOf(collectionOf(action.request.path));
    if (own && this.guard.owns(own, kind) && !this.created.some((c) => c.id === own && c.kind === kind)) this.created.push({ action: id, id: own, kind, path: input.path ?? {} });
  }

  private forget(action: CatalogAction, input: ActionInput): void {
    const item = pathItems(action, input).at(-1);
    const index = this.created.findIndex((c) => c.id === item?.id && c.kind === kindOf(item.kind));
    if (index >= 0) this.created.splice(index, 1);
  }

  /** The read of one item that shares its address with this delete. */
  private readOf(action: CatalogAction) {
    return listActions(this.product.id).find((a) => a.request.method === "GET" && a.request.baseUrl === action.request.baseUrl && a.request.path.replace(/\{[^}]+\}/g, "{}") === action.request.path.replace(/\{[^}]+\}/g, "{}"));
  }

  private inputFor(action: CatalogAction, item: { id: string; path: Record<string, unknown> }): ActionInput {
    const names = [...action.request.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
    return { path: { ...Object.fromEntries(names.slice(0, -1).map((name) => [name, item.path[name]])), [names.at(-1)!]: item.id } };
  }

  private async existing(action: CatalogAction): Promise<Set<string>> {
    const found = new Set<string>();
    const read = this.readOf(action);
    const kind = kindOf(action.request.path.split("/").at(-2) ?? "");
    for (const item of this.created.filter((c) => c.kind === kind)) {
      if (read && (await this.read(read, this.inputFor(read, item))).ok) found.add(item.id);
    }
    return found;
  }

  private read(action: CatalogAction, input: ActionInput) {
    return executeAction(action, input, { product: this.product, fetch: this.options.fetch });
  }

  private async gone(action: CatalogAction, target: Execution, existed: Set<string>): Promise<ReplayRecord["check"]> {
    const id = pathItems(action, target.input).at(-1)?.id ?? "";
    const read = this.readOf(action);
    if (!read || !existed.has(id)) return null;
    const names = [...read.request.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
    const values = pathItems(action, target.input).map((item) => item.id);
    const { status } = await this.read(read, { path: Object.fromEntries(names.map((name, i) => [name, values[i]])) });
    return { action: read.id, status, confirmed: status === 404 };
  }

  /** Removes what the session created, newest first. Returns what stayed. */
  async cleanUp() {
    for (const item of [...this.created].reverse()) {
      const action = listActions(this.product.id).find((a) => isDelete(a) && kindOf(a.request.path.split("/").at(-2) ?? "") === item.kind && a.request.path.startsWith(`${getAction(item.action)?.request.path}/{`));
      if (!action || !this.options.clean) continue;
      const input = this.inputFor(action, item);
      if (this.refuse(action, input) || !(await this.read(action, input)).ok) continue;
      this.forget(action, input);
    }
    return this.testItems;
  }

  /** Reads the effect back in code, so the agent never grades itself. */
  private async confirm(action: CatalogAction, target: Execution, name: string): Promise<ReplayRecord["check"]> {
    const run = (read: CatalogAction, input: ActionInput) => executeAction(read, input, { product: this.product, fetch: this.options.fetch });
    if (action.risk === "read") {
      const again = await run(action, target.input);
      const keys = (value: unknown) => JSON.stringify(value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).sort() : typeof value);
      return { action: action.id, status: again.status, confirmed: again.ok && keys(again.data) === keys(target.response) };
    }
    const sent = strings(target.input.body).filter((text) => text.includes(this.marker));
    const unique = sent.filter((text) => text.includes(name));
    const wanted = unique.length ? unique : sent;
    if (!wanted.length) return null;
    const reads = listActions(this.product.id).filter((a) => a.risk === "read" && a.request.method === "GET" && a.request.baseUrl === action.request.baseUrl);
    const root = action.request.path.replace(/\/\{[^}]+\}.*$/, "");
    const candidates = [
      ...reads.filter((a) => a.id === action.verifyWith),
      ...reads.filter((a) => a.id !== action.verifyWith && a.request.path.startsWith(root)),
    ].slice(0, 6);
    let last: ReplayRecord["check"] = null;
    for (const read of candidates) {
      const input = readInput(read, target);
      if (!input) continue;
      const result = await run(read, input);
      const text = JSON.stringify(result.data);
      last = { action: read.id, status: result.status, confirmed: result.ok && wanted.every((value) => text.includes(JSON.stringify(value).slice(1, -1))) };
      if (last.confirmed) return last;
    }
    return last;
  }

  private save(action: CatalogAction, record: ReplayRecord): ReplayRecord {
    db().prepare("INSERT OR REPLACE INTO replays(action_id, json, at) VALUES (?, ?, ?)").run(action.id, JSON.stringify(record), record.at);
    upsertActions([{ ...action, replay: { status: record.status, at: record.at, ref: `replays.json#${action.id}`, note: record.note } }]);
    return record;
  }
}

/** Deletes one addressed item. Anything broader is never run here. */
const isDelete = (a: CatalogAction) => a.risk === "destructive" && a.request.method === "DELETE" && /[^/{}]+\/\{[^}]+\}$/.test(a.request.path);

function history(threadId: string): Execution[] {
  return db()
    .prepare("SELECT action_id, request, status, ok, response FROM executions WHERE thread_id = ? ORDER BY rowid")
    .all(threadId)
    .map((row) => ({
      action: String(row.action_id), input: JSON.parse(String(row.request)) as ActionInput,
      status: row.status === null ? null : Number(row.status), ok: row.ok === 1, response: JSON.parse(String(row.response ?? "null")),
    }));
}

function createdId(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const direct = Object.entries(response).find(([key, value]) => isIdKey(key) && (typeof value === "string" || typeof value === "number"));
  if (direct) return String(direct[1]);
  const nested = Object.values(response).find((value) => value && typeof value === "object" && !Array.isArray(value));
  return nested ? createdId(nested) : null;
}

function reasonOf(response: unknown): string {
  const message = (response as { message?: unknown } | null)?.message;
  return typeof message === "string" ? `: ${String(redactJson(message)).slice(0, 160).replace(/\.$/, "")}` : "";
}

/** Fills a read from what the write used and returned; null when it can't. */
function readInput(read: CatalogAction, target: Execution): ActionInput | null {
  const names = [...read.request.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);
  const path: Record<string, unknown> = {};
  for (const name of names) {
    const value = target.input.path?.[name] ?? (names.length === 1 ? (createdId(target.response) ?? Object.values(target.input.path ?? {})[0]) : undefined);
    if (value === undefined || value === null) return null;
    path[name] = value;
  }
  const query = (read.request.inputSchema as Schema).properties?.query?.properties ?? {};
  return {
    path,
    query: {
      ...(query.limit ? { limit: Math.min(50, query.limit.maximum ?? 50) } : {}),
      ...(query.sort?.enum?.includes("desc") ? { sort: "desc" } : {}),
    },
  };
}

/** Creates first, then what needs an ID, so later actions have test items. */
export function replayOrder(actions: CatalogAction[], clean = false): CatalogAction[] {
  const rank = (a: CatalogAction) => {
    const needsId = a.request.path.includes("{");
    // Folders go last: deleting one also deletes the lists inside it.
    if (isDelete(a)) return /folder/.test(a.request.path) ? 5 : 4;
    if (a.risk === "read") return needsId ? 3 : 0;
    return needsId ? 2 : 1;
  };
  return actions
    .filter((a) => (a.risk === "read" || a.risk === "write" || (clean && isDelete(a))) && !a.deprecated)
    .sort((a, b) => rank(a) - rank(b));
}
