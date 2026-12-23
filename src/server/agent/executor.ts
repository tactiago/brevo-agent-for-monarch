import { randomUUID } from "node:crypto";
import type { CatalogAction } from "../catalog/schema.ts";
import { dataVersion, db, now } from "../db.ts";
import { redactSecretsOnly } from "../discovery/capture/redact.ts";
import type { ProductProfile } from "../products/types.ts";
import { deleteSecret, readSecret } from "../vault/vault.ts";

export type ActionInput = {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
};

export type ExecutionResult = {
  executionId: string;
  ok: boolean;
  status: number | null;
  data: unknown;
  error?: string;
};

export type ProductSession = {
  cookies: {
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    secure: boolean;
  }[];
  origins: { origin: string; localStorage: { name: string; value: string }[] }[];
  /** Auth headers the product's own app sent, by host. */
  headers: Record<string, Record<string, string>>;
  /** How the browser that signed in introduces itself. Brevo ends a session that changes browser. */
  browser?: Record<string, string>;
};

export class InputError extends Error {}

type Schema = { properties?: Record<string, Schema>; required?: string[] };

/** Reports every missing field at once, so the agent can fix them in one go. */
export function missingFields(action: CatalogAction, input: ActionInput): string[] {
  const root = action.request.inputSchema as Schema;
  const missing: string[] = [];
  for (const [part, schema] of Object.entries(root.properties ?? {})) {
    const value = input[part as keyof ActionInput] as Record<string, unknown> | undefined;
    if (value === undefined && root.required?.includes(part) && !schema.required?.length) {
      missing.push(part);
      continue;
    }
    // An optional body may be left out. A query with required fields may not.
    if (value === undefined && !root.required?.includes(part) && part !== "query") continue;
    for (const field of schema.required ?? []) {
      // Empty text can be a real value: Brevo reads folder_id="" as every folder.
      if (value?.[field] === undefined || (part === "path" && value[field] === "")) missing.push(`${part}.${field}`);
    }
  }
  return missing;
}

export function buildUrl(action: CatalogAction, input: ActionInput): URL {
  const path = action.request.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = input.path?.[name];
    if (value === undefined || value === null || value === "") {
      throw new InputError(`Missing path.${name}`);
    }
    // "." and ".." survive encodeURIComponent and would change the route.
    if (/^\.{1,2}$/.test(String(value))) throw new InputError(`Invalid path.${name}`);
    return encodeURIComponent(String(value));
  });
  const url = new URL(action.request.baseUrl.replace(/\/$/, "") + path);
  const root = action.request.inputSchema as Schema;
  for (const [name, value] of Object.entries(input.query ?? {})) {
    if (value === undefined || value === null) continue;
    const schema = root.properties?.query?.properties?.[name] as { explode?: boolean } | undefined;
    if (Array.isArray(value)) {
      if (schema?.explode === false) url.searchParams.set(name, value.join(","));
      else for (const item of value) url.searchParams.append(name, String(item));
    } else {
      url.searchParams.set(name, typeof value === "object" ? JSON.stringify(value) : String(value));
    }
  }
  return url;
}

export function cookieHeader(session: ProductSession, url: URL): string {
  const seconds = Date.now() / 1000;
  return session.cookies
    .filter((c) => {
      const domain = c.domain.replace(/^\./, "");
      const hostOk = c.domain.startsWith(".")
        ? url.hostname === domain || url.hostname.endsWith(`.${domain}`)
        : url.hostname === domain;
      const pathOk =
        url.pathname === c.path ||
        url.pathname.startsWith(c.path.endsWith("/") ? c.path : `${c.path}/`);
      return hostOk && pathOk && (c.expires < 0 || c.expires > seconds);
    })
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

/** Resolves "cookie:name", "local:key" or "header:name" to a session value. */
function sessionValue(session: ProductSession, ref: string, url: URL): string {
  const [kind, ...rest] = ref.split(":");
  const name = rest.join(":");
  const value =
    kind === "cookie"
      ? session.cookies.find((c) => c.name === name)?.value
      : kind === "local"
        ? session.origins.flatMap((o) => o.localStorage).find((i) => i.name === name)?.value
        : session.headers[url.hostname]?.[name];
  if (!value) throw new InputError("Your product session is incomplete. Sign in again.");
  return kind === "cookie" ? decodeURIComponent(value) : value;
}

function authHeaders(
  action: CatalogAction,
  product: ProductProfile,
  url: URL,
): Record<string, string> {
  if (url.protocol !== "https:" || !product.hosts.test(url.hostname)) {
    throw new InputError(`Refusing to call ${url.hostname}: it is not a ${product.name} host.`);
  }
  if (action.access === "none") return {};
  if (action.access === "api_key") {
    if (!product.apiKey || url.hostname !== product.apiKey.host) {
      throw new InputError("This action has no API key configuration.");
    }
    const key = readSecret("product_api_key");
    if (!key) throw new InputError(`Add your ${product.apiKey.label} in Vault to run this action.`);
    return { [product.apiKey.header]: key };
  }
  const raw = readSecret("product_session");
  if (!raw) throw new InputError(`Sign in to ${product.name} in Vault to run this action.`);
  const session = JSON.parse(raw) as ProductSession;
  const app = new URL(product.appUrl);
  return {
    ...session.browser,
    cookie: cookieHeader(session, url),
    origin: app.origin,
    referer: app.href,
    ...Object.fromEntries(
      Object.entries(action.request.sessionHeaders).map(([name, ref]) => [
        name,
        sessionValue(session, ref, url),
      ]),
    ),
  };
}

function encodeBody(action: CatalogAction, body: unknown): { body?: BodyInit; type?: string } {
  if (body === undefined || action.request.method === "GET") return {};
  const type = action.request.contentType ?? "application/json";
  if (type.includes("multipart/form-data")) {
    const form = new FormData();
    for (const [name, value] of Object.entries(body as Record<string, unknown>)) {
      const file = value as { filename?: string; content?: string } | null;
      if (file && typeof file === "object" && typeof file.content === "string") {
        form.append(name, new Blob([file.content]), file.filename ?? "file.txt");
      } else {
        form.append(name, typeof value === "object" ? JSON.stringify(value) : String(value));
      }
    }
    return { body: form };
  }
  if (type.includes("x-www-form-urlencoded")) {
    return { body: new URLSearchParams(body as Record<string, string>), type };
  }
  return { body: JSON.stringify(body), type };
}

/** The product points to its sign-in page: the session is over, not just this call. */
function sessionEnded(product: ProductProfile, response: Response, text: string): boolean {
  const login = new URL(product.loginUrl).hostname;
  if (response.ok || login === new URL(product.appUrl).hostname) return false;
  return `${response.headers.get("location") ?? ""} ${[401, 403].includes(response.status) ? text : ""}`.includes(`//${login}`);
}

const MAX_RESULT_CHARS = 24_000;

function shrink(value: unknown): unknown {
  const text = JSON.stringify(value) ?? "null";
  if (text.length <= MAX_RESULT_CHARS) return value;
  if (Array.isArray(value)) {
    let items = value;
    while (items.length > 1 && JSON.stringify(items).length > MAX_RESULT_CHARS)
      items = items.slice(0, Math.ceil(items.length / 2));
    return { truncated: true, total: value.length, items };
  }
  return { truncated: true, preview: text.slice(0, MAX_RESULT_CHARS) };
}

export async function executeAction(
  action: CatalogAction,
  input: ActionInput,
  context: { product: ProductProfile; threadId?: string; fetch?: typeof fetch },
): Promise<ExecutionResult> {
  const missing = missingFields(action, input);
  if (missing.length) throw new InputError(`Missing required fields: ${missing.join(", ")}`);
  const url = buildUrl(action, input);
  const encoded = encodeBody(action, input.body);
  const headers: Record<string, string> = {
    accept: "application/json",
    ...action.request.fixedHeaders,
    ...(encoded.type ? { "content-type": encoded.type } : {}),
    // Auth goes last: neither the catalog nor the agent can override it.
    ...authHeaders(action, context.product, url),
  };

  const session = action.access === "session" ? readSecret("product_session") : null;
  const executionId = randomUUID();
  const started = Date.now();
  const version = dataVersion();
  let status: number | null = null;
  let data: unknown = null;
  let error: string | undefined;
  try {
    const response = await (context.fetch ?? fetch)(url, {
      method: action.request.method,
      headers,
      body: encoded.body,
      // Following a redirect could carry credentials to another host.
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    status = response.status;
    const text = await response.text();
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { nonJson: true, preview: text.slice(0, 300) };
    }
    if (session && sessionEnded(context.product, response, text)) {
      error = `Your ${context.product.name} sign-in has ended. Sign in again in Vault to run private actions.`;
      // Someone may have signed in again while this call was running.
      if (readSecret("product_session") === session) deleteSecret("product_session");
    } else if (status >= 300 && status < 400) error = "The product redirected this call, which usually means the session expired.";
    else if (status === 401) error = "Not authorized. The saved key or session may be invalid or expired.";
    else if (status >= 400) error = `${context.product.name} answered ${status}.`;
    else if ((data as { nonJson?: boolean } | null)?.nonJson && action.access === "session") {
      error = "The product returned a page instead of data. Sign in again.";
    }
  } catch (cause) {
    error =
      (cause as Error).name === "TimeoutError"
        ? "The call timed out. It may still have been applied, so check before retrying."
        : "The call could not be completed.";
  }

  const result: ExecutionResult = {
    executionId,
    ok: !error,
    status,
    data: shrink(redactSecretsOnly(data)),
    ...(error ? { error } : {}),
  };
  if (version !== dataVersion()) return result;
  db()
    .prepare(
      `INSERT INTO executions(id, thread_id, action_id, request, status, ok, response, duration_ms, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      executionId,
      context.threadId ?? null,
      action.id,
      JSON.stringify(redactSecretsOnly(input)),
      status,
      result.ok ? 1 : 0,
      JSON.stringify(result.data),
      Date.now() - started,
      now(),
    );
  return result;
}
