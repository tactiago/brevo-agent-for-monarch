import { classifyRisk } from "../../catalog/risk.ts";
import type { ProductProfile } from "../../products/types.ts";
import { collectIds, isIdKey, templatePath } from "../normalize/shape.ts";

export type GuardedRequest = { method: string; url: string; body: string | null };
export type Verdict = {
  allow: boolean;
  /** Worth cataloging even when blocked: we still learn its request shape. */
  record: boolean;
  reason: string;
};

const READ_VERB = /(^|[/_-])(search|list|query|filter|count|preview|validate|check|find|lookup|autocomplete|stats|statistics|fetch|get)([/_-]|$)/i;
const SIGN_OUT = /log-?_?out|sign-?_?out/i;

const VERB_SEGMENT = /^(v\d+|create|save|new|add|update|edit|upsert|duplicate|clone|copy|draft)$/i;

/** Last part of a path that names a thing: /v2/segments/create -> segments */
export const collectionOf = (path: string) =>
  templatePath(path).template.split("/").findLast((s) => s && !s.startsWith("{") && !VERB_SEGMENT.test(s)) ?? "";

/** "landing-pages", "landingPageId" and "landing_page_ids" are one kind. */
export const kindOf = (name: string) =>
  name.replace(/[^A-Za-z0-9]/g, "").replace(/\d+$/, "").replace(/(ids?|uuid|guid)$/i, "").toLowerCase().replace(/ies$/, "y").replace(/([^s])s$/, "$1");

function parse(body: string | null): unknown {
  if (!body) return null;
  try {
    return JSON.parse(body);
  } catch {
    return /^[\w.[\]%-]+=/.test(body) ? Object.fromEntries(new URLSearchParams(body)) : body;
  }
}

function graphqlKind(body: unknown): "query" | "mutation" | null {
  const first = Array.isArray(body) ? body : [body];
  const texts = first.map((b) => (b as { query?: unknown } | null)?.query);
  if (!texts.length || !texts.every((q) => typeof q === "string" && /^[\s#]*(query|mutation|fragment|\{)/.test(q))) return null;
  return texts.some((q) => /\bmutation\b/.test(q as string)) ? "mutation" : "query";
}

/**
 * Network-level safety net for discovery. The model is told the same rules,
 * but nothing here depends on it following them.
 */
export class DiscoveryGuard {
  /** ID to the kinds of item it names: list 7 and contact 7 can both exist. */
  private readonly owned = new Map<string, Set<string>>();
  readonly marker: string;
  private readonly product: ProductProfile;

  constructor(product: ProductProfile, marker: string) {
    this.product = product;
    this.marker = marker;
  }

  check({ method, url, body }: GuardedRequest): Verdict {
    const target = new URL(url);
    if (SIGN_OUT.test(target.pathname)) return { allow: false, record: false, reason: "would sign out" };
    const safe = ["GET", "HEAD", "OPTIONS"].includes(method);
    if (!this.product.hosts.test(target.hostname)) {
      return { allow: safe, record: false, reason: safe ? "third-party asset" : "third-party write" };
    }
    if (this.product.ignoredHosts.test(target.hostname)) {
      // Token refreshes live on the sign-in hosts and must keep working.
      const auth = /^(login|auth|account-app)\./.test(target.hostname);
      return { allow: safe || auth, record: false, reason: auth ? "sign-in host" : "telemetry" };
    }
    if (safe) return { allow: true, record: method === "GET", reason: "read" };

    const payload = parse(body);
    const graphql = graphqlKind(payload);
    if (graphql === "query") return { allow: true, record: true, reason: "GraphQL query" };
    const name = graphql ? String((payload as { operationName?: string }).operationName ?? "") : "";
    const risk = classifyRisk({ method, path: target.pathname, title: name });
    if (risk !== "write") return { allow: false, record: true, reason: `${risk} is never run during discovery` };
    if (method === "POST" && !graphql && READ_VERB.test(target.pathname)) {
      return { allow: true, record: true, reason: "read-style POST" };
    }
    if (this.touchesOnlyTestItems(target, payload)) return { allow: true, record: true, reason: "test item" };
    return { allow: false, record: true, reason: "write outside test items" };
  }

  /**
   * An edit must address an item this run created. A creation must carry the
   * run's marker and must not address any existing record in its path.
   */
  private touchesOnlyTestItems(url: URL, payload: unknown): boolean {
    const ids = Object.entries(templatePath(url.pathname).params);
    if (ids.length) return ids.every(([name, id]) => this.owns(id, name));
    const own = (payload as { id?: unknown } | null)?.id;
    if (own !== undefined && own !== null && own !== "" && own !== 0) return this.owns(String(own), collectionOf(url.pathname));
    return JSON.stringify(payload ?? "").includes(this.marker);
  }

  /** Learns the IDs of items created by an allowed, marked write. */
  learn(request: GuardedRequest, status: number, responseBody: unknown): void {
    if (request.method !== "POST" || status < 200 || status >= 300) return;
    if (this.check(request).reason !== "test item") return;
    // References the request already carried belong to the account, not to us.
    const sent = new Set(collectIds(parse(request.body)).keys());
    const visit = (value: unknown, depth: number) => {
      if (!value || typeof value !== "object" || depth > 2) return;
      for (const [key, inner] of Object.entries(value)) {
        // Only the item's own ID, not its owner's or organization's.
        const itself = /^(_?id|uuid|guid)$/i.test(key);
        const creates = isIdKey(key) && !/(user|account|org|organi[sz]ation|owner|company|client|tenant|parent|folder|created|updated)/i.test(key);
        if ((itself || creates) && (typeof inner === "string" || typeof inner === "number") && !sent.has(String(inner))) {
          const kinds = this.owned.get(String(inner)) ?? new Set<string>();
          kinds.add(kindOf(collectionOf(new URL(request.url).pathname)));
          if (!itself) kinds.add(kindOf(key));
          this.owned.set(String(inner), kinds);
        } else if (!Array.isArray(inner) && !/(user|account|org|owner|company|client|tenant|creator)/i.test(key)) {
          visit(inner, depth + 1);
        }
      }
    };
    visit(responseBody, 0);
  }

  /** Created by this run, or named after it, like a test contact's email. */
  owns(id: string, kind: string): boolean {
    return id.includes(this.marker) || !!this.owned.get(id)?.has(kindOf(kind));
  }
}
