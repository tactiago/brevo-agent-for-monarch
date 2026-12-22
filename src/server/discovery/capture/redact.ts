/**
 * Redaction runs in code, before anything is shown to a model, logged or
 * written to the catalog. Raw traffic only ever lives in `.data/`.
 */

export const REDACTED = "[REDACTED]";

/** Headers that are safe to keep verbatim. Everything else keeps its name only. */
const SAFE_HEADERS = new Set([
  "accept",
  "content-type",
  "x-requested-with",
]);

const SECRET_KEY =
  /pass(word|wd)?|secret|token|api[-_]?key|authorization|cookie|session|csrf|xsrf|jwt|otp|signature|credential|private[-_]?key/i;

const EMAIL = /[A-Z0-9._%+-]+(?:@|%40)[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const KNOWN_KEYS =
  /\b(?:xkeysib-|xsmtpsib-|sk-ant-|sk-|AIza|AQ\.)[\w.-]{16,}/g;
const LONG_OPAQUE = /\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{40,}\b/g;
const PHONE = /(?<![\w.])\+\d[\d\s().-]{7,}\d/g;

const TEST_DOMAINS = /(?:@|%40)(?:[\w-]+\.)*example\.(?:com|org|net)$/i;

export function redactString(value: string): string {
  return value
    .replace(JWT, REDACTED)
    .replace(KNOWN_KEYS, REDACTED)
    .replace(EMAIL, (email) =>
      TEST_DOMAINS.test(email) ? email : "[EMAIL]",
    )
    .replace(PHONE, "[PHONE]")
    .replace(LONG_OPAQUE, REDACTED);
}

/**
 * For results shown to the account owner in chat: secrets still go, but their
 * own contacts stay readable. Never use this for anything that is committed.
 */
export function redactSecretsOnly(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (SECRET_KEY.test(key)) return REDACTED;
    return value.replace(JWT, REDACTED).replace(KNOWN_KEYS, REDACTED);
  }
  if (Array.isArray(value)) return value.map((v) => redactSecretsOnly(v, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, redactSecretsOnly(v, k)]),
    );
  }
  return value;
}

export function redactJson(value: unknown, key = ""): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (SECRET_KEY.test(key) && typeof value !== "object") return REDACTED;
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redactJson(item, key));
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [redactString(k), redactJson(v, k)]),
    );
  }
  return value;
}

export function redactHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name.toLowerCase(),
      SAFE_HEADERS.has(name.toLowerCase()) ? value : REDACTED,
    ]),
  );
}

export function redactUrl(raw: string): string {
  const url = new URL(raw);
  url.username = "";
  url.password = "";
  url.hash = "";
  for (const [name, value] of [...url.searchParams]) {
    url.searchParams.set(
      name,
      SECRET_KEY.test(name) ? REDACTED : redactString(value),
    );
  }
  url.pathname = url.pathname
    .split("/")
    .map((part) => redactString(part))
    .join("/");
  return decodeURI(url.toString());
}

/** Bodies that are not JSON are described, never copied. */
export function redactBody(body: string | null | undefined): unknown {
  if (!body) return null;
  try {
    return redactJson(JSON.parse(body));
  } catch {
    return `[non-JSON body, ${body.length} chars]`;
  }
}
