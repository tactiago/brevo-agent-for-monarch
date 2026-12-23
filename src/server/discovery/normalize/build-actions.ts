import type { ProductSession } from "../../agent/executor.ts";
import { classifyRisk } from "../../catalog/risk.ts";
import { slug, type CatalogAction, type JsonSchema } from "../../catalog/schema.ts";
import type { Exchange } from "../capture/recorder.ts";
import { redactHeaders, redactString } from "../capture/redact.ts";
import { collectIds, inferSchema, isIdKey, safeExample, templatePath } from "./shape.ts";

/** An action before the LLM names it, plus the context it needs to do so. */
export type Draft = {
  key: string;
  action: CatalogAction;
  screens: string[];
  triggers: string[];
  blocked: string | null;
};

const BROWSER_HEADERS =
  /^(:.*|accept.*|cookie|host|origin|referer|user-agent|content-(length|type)|connection|pragma|cache-control|dnt|priority|sec-.*|if-.*|traceparent|tracestate|baggage|sentry-trace|x-datadog-.*|newrelic|x-newrelic-.*|x-request-id|x-correlation-id|range|te|upgrade-.*)$/i;
const CREDENTIAL_HEADER = /auth|token|csrf|xsrf|session|secret|key|cookie|jwt|signature/i;

function parseBody(exchange: Exchange): { value: unknown; type: string | null } {
  if (!exchange.requestBody) return { value: undefined, type: null };
  const type = (exchange.requestHeaders["content-type"] ?? "").split(";")[0]!.trim() || null;
  try {
    return { value: JSON.parse(exchange.requestBody), type: type ?? "application/json" };
  } catch {
    if (type?.includes("urlencoded")) {
      return { value: Object.fromEntries(new URLSearchParams(exchange.requestBody)), type };
    }
    return { value: undefined, type };
  }
}

/** Points a header at the session value it came from, never at the value. */
function headerSources(
  exchanges: Exchange[],
  session: ProductSession,
): { fixed: Record<string, string>; fromSession: Record<string, string> } {
  const fixed: Record<string, string> = {};
  const fromSession: Record<string, string> = {};
  const names = Object.keys(exchanges[0]!.requestHeaders).filter(
    (name) => !BROWSER_HEADERS.test(name) && exchanges.every((e) => name in e.requestHeaders),
  );
  for (const name of names) {
    const value = exchanges.at(-1)!.requestHeaders[name]!;
    const cookie = session.cookies.find(
      (c) => c.value.length > 5 && (c.value === value || safeDecode(c.value) === value),
    );
    const local = session.origins
      .flatMap((o) => o.localStorage)
      .find((item) => item.value.length > 5 && item.value === value);
    if (cookie) fromSession[name] = `cookie:${cookie.name}`;
    else if (local) fromSession[name] = `local:${local.name}`;
    else if (CREDENTIAL_HEADER.test(name) || value.length > 24 || /\d{4,}/.test(value)) {
      fromSession[name] = `header:${name}`;
    } else fixed[name] = value;
  }
  return { fixed, fromSession };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function graphqlName(body: unknown): string | null {
  const b = body as { query?: unknown; operationName?: unknown } | undefined;
  if (typeof b?.query !== "string" || !/^[\s#]*(query|mutation|fragment|\{)/.test(b.query)) return null;
  return String(b.operationName ?? b.query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? "anonymous");
}

const objectSchema = (samples: Record<string, unknown>[], allRequired: boolean): JsonSchema => {
  const schema = inferSchema(samples) as JsonSchema & { properties?: Record<string, unknown>; required?: string[] };
  schema.type = "object";
  schema.properties ??= {};
  if (allRequired) schema.required = Object.keys(schema.properties);
  return schema;
};

/** Values of a query string are always text; recover numbers and booleans. */
const typed = (value: string): unknown =>
  /^-?\d{1,15}$/.test(value) ? Number(value) : value === "true" ? true : value === "false" ? false : value;

/**
 * Turns raw traffic into drafts. Everything here is deterministic: the LLM
 * later writes names and descriptions, but never the technical contract.
 */
export function buildDrafts(
  exchanges: Exchange[],
  options: { product: string; session: ProductSession; publicActions: CatalogAction[]; evidenceRef: string },
): Draft[] {
  const publicKeys = new Set(
    options.publicActions.map(
      (a) => `${a.request.method} ${new URL(a.request.baseUrl).hostname}${new URL(a.request.baseUrl).pathname.replace(/\/$/, "")}${a.request.path.replace(/\{[^}]+\}/g, "{}")}`,
    ),
  );
  const groups = new Map<string, Exchange[]>();
  for (const exchange of exchanges) {
    const url = new URL(exchange.url);
    const { template } = templatePath(url.pathname);
    const { value } = parseBody(exchange);
    const operation = graphqlName(value);
    const bare = `${exchange.method} ${url.hostname}${template.replace(/\{[^}]+\}/g, "{}")}`;
    if (publicKeys.has(bare)) continue;
    const key = operation ? `${bare}#${operation}` : bare;
    groups.set(key, [...(groups.get(key) ?? []), exchange]);
  }

  const drafts: Draft[] = [];
  for (const [key, all] of groups) {
    const worked = all.filter((e) => e.status !== null && e.status >= 200 && e.status < 300);
    const blocked = all.filter((e) => e.blocked);
    // Only failures: nothing proves this endpoint does anything useful.
    if (!worked.length && !blocked.length) continue;
    const samples = worked.length ? worked : blocked;
    const first = samples[0]!;
    const url = new URL(first.url);
    const { template } = templatePath(url.pathname);
    const parsed = samples.map((e) => ({
      path: templatePath(new URL(e.url).pathname).params as Record<string, unknown>,
      query: Object.fromEntries([...new URL(e.url).searchParams].map(([k, v]) => [k, typed(v)])),
      ...parseBody(e),
    }));
    const bodies = parsed.map((p) => p.value).filter((v) => v !== undefined);
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    if (Object.keys(parsed[0]!.path).length) {
      properties.path = objectSchema(parsed.map((p) => p.path), true);
      required.push("path");
    }
    if (parsed.some((p) => Object.keys(p.query).length)) {
      properties.query = objectSchema(parsed.map((p) => p.query), false);
      if ((properties.query.required as string[] | undefined)?.length) required.push("query");
    }
    if (bodies.length) {
      properties.body = inferSchema(bodies);
      required.push("body");
    }
    const { fixed, fromSession } = headerSources(samples, options.session);
    const operation = graphqlName(parsed[0]!.value);
    const isQuery = operation && !/\bmutation\b/.test(String((parsed[0]!.value as { query: string }).query));
    const lastPart = template.split("/").filter((p) => p && !p.startsWith("{")).slice(-2).join("_");
    const example = parsed.at(-1)!;
    drafts.push({
      key,
      screens: [...new Set(all.map((e) => e.screen))].slice(0, 5),
      triggers: [...new Set(all.map((e) => e.trigger).filter((t): t is string => !!t))].slice(0, 5),
      blocked: worked.length ? null : blocked[0]!.blocked,
      action: {
        id: `private.${slug(`${first.method} ${operation ?? lastPart}`)}`,
        product: options.product,
        title: `${first.method} ${operation ?? template}`,
        description: "",
        category: "Uncategorized",
        visibility: "private",
        access: "session",
        risk: isQuery ? "read" : classifyRisk({ method: first.method, path: template, title: operation ?? "" }),
        deprecated: false,
        request: {
          method: first.method as CatalogAction["request"]["method"],
          baseUrl: url.origin,
          path: template,
          contentType: parsed[0]!.type,
          inputSchema: { type: "object", properties, required },
          fixedHeaders: fixed,
          sessionHeaders: fromSession,
          examples: [
            {
              ...(properties.path ? { path: safeExample(example.path) } : {}),
              ...(properties.query ? { query: safeExample(example.query) } : {}),
              // Reads may carry account data, so only agent-made bodies are kept.
              ...(bodies.length ? { body: safeExample(example.value) } : {}),
            },
          ],
        },
        response: {
          success: worked.length
            ? [...new Set(worked.map((e) => e.status!))].map((status) => {
                const found = worked.filter((e) => e.status === status && e.responseBody !== null);
                return {
                  status: String(status),
                  description: "Observed response",
                  schema: found.length ? inferSchema(found.map((e) => e.responseBody)) : null,
                  examples: [],
                };
              })
            : [],
          errors: [...new Set(all.filter((e) => e.status && e.status >= 400).map((e) => e.status!))].map(
            (status) => ({
              status: String(status),
              description: "Observed error",
              schema: inferSchema(
                all.filter((e) => e.status === status && e.responseBody !== null).map((e) => e.responseBody),
              ),
            }),
          ),
        },
        dependsOn: [],
        verifyWith: null,
        evidence: [
          {
            source: "capture",
            ref: options.evidenceRef,
            note: worked.length
              ? `Observed ${worked.length} time(s) in the signed-in app.`
              : `Request observed but blocked before it was sent (${blocked[0]!.blocked}).`,
            capture: {
              at: samples.at(-1)!.at,
              screen: redactString(samples.at(-1)!.screen),
              trigger: samples.at(-1)!.trigger && redactString(samples.at(-1)!.trigger!),
              request: {
                method: first.method,
                url: `${url.origin}${template}`,
                headers: redactHeaders(samples.at(-1)!.requestHeaders),
                body: safeExample(example.value) ?? null,
              },
              response: worked.length
                ? {
                    status: worked.at(-1)!.status!,
                    schema: worked.at(-1)!.responseBody === null ? null : inferSchema([worked.at(-1)!.responseBody]),
                  }
                : null,
            },
          },
        ],
        replay: { status: "untested", at: null, ref: null, note: null },
      },
    });
  }
  linkObservedIds(drafts, exchanges);
  return drafts;
}

/** Links an ID used by one action to the read action whose response held it. */
function linkObservedIds(drafts: Draft[], exchanges: Exchange[]): void {
  const keyOf = (e: Exchange) => {
    const url = new URL(e.url);
    const operation = graphqlName(parseBody(e).value);
    const bare = `${e.method} ${url.hostname}${templatePath(url.pathname).template.replace(/\{[^}]+\}/g, "{}")}`;
    return operation ? `${bare}#${operation}` : bare;
  };
  const byKey = new Map(drafts.map((d) => [d.key, d]));
  const sources = new Map<string, Draft>();
  for (const e of exchanges) {
    const draft = byKey.get(keyOf(e));
    if (draft?.action.risk !== "read") continue;
    // A read by ID only echoes the ID, so it cannot be where it comes from.
    if (/\{[^}]+\}$/.test(draft.action.request.path)) continue;
    for (const id of collectIds(e.responseBody).keys()) if (!sources.has(id)) sources.set(id, draft);
  }
  for (const e of exchanges) {
    const draft = byKey.get(keyOf(e));
    if (!draft) continue;
    const used: [string, string][] = [
      ...Object.entries(templatePath(new URL(e.url).pathname).params).map(([k, v]): [string, string] => [`path.${k}`, v]),
      ...[...new URL(e.url).searchParams].filter(([k]) => isIdKey(k)).map(([k, v]): [string, string] => [`query.${k}`, v]),
      ...[...collectIds(parseBody(e).value)].map(([v, k]): [string, string] => [`body.${k}`, v]),
    ];
    for (const [field, value] of used) {
      const source = sources.get(value);
      if (!source || source === draft || draft.action.dependsOn.some((d) => d.field === field)) continue;
      draft.action.dependsOn.push({ field, actionId: source.action.id });
    }
  }
}
