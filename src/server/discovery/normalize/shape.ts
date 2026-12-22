import type { JsonSchema } from "../../catalog/schema.ts";
import { redactJson } from "../capture/redact.ts";

const ID_SEGMENT =
  /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24}|(?=[^/]*\d)(?=[^/]*[A-Za-z])[\w-]{16,}|[^/@]+(@|%40)[^/]+)$/i;

export const isId = (segment: string) => ID_SEGMENT.test(segment);

const singular = (word: string) =>
  word.replace(/ies$/, "y").replace(/(ss)$/, "$1").replace(/([^s])s$/, "$1");

/** /lists/42/contacts/7 -> /lists/{listId}/contacts/{contactId} */
export function templatePath(path: string): { template: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  let previous = "item";
  const template = path
    .split("/")
    .map((segment) => {
      if (!segment || !isId(segment)) {
        if (segment && !/^v\d+$/.test(segment)) previous = segment;
        return segment;
      }
      const base = singular(previous.replace(/[^A-Za-z0-9]+(\w)/g, (_, c: string) => c.toUpperCase()));
      let name = `${base.charAt(0).toLowerCase()}${base.slice(1)}Id`;
      for (let n = 2; name in params; n++) name = name.replace(/\d*$/, String(n));
      params[name] = decodeURIComponent(segment);
      return `{${name}}`;
    })
    .join("/");
  return { template, params };
}

const typeOf = (value: unknown) =>
  value === null ? "null"
  : Array.isArray(value) ? "array"
  : typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number")
  : typeof value;

/**
 * Describes observed values as JSON Schema without copying any of them.
 * A field is required only when at least two samples agree, because a single
 * capture cannot tell required from optional.
 */
export function inferSchema(samples: unknown[], depth = 0): JsonSchema {
  const types = [...new Set(samples.map(typeOf))];
  if (types.includes("number")) types.splice(0, types.length, ...types.filter((t) => t !== "integer"));
  const schema: JsonSchema = { type: types.length === 1 ? types[0] : types };
  if (depth > 12) return schema;
  const objects = samples.filter((s): s is Record<string, unknown> => typeOf(s) === "object");
  if (objects.length) {
    const keys = [...new Set(objects.flatMap((o) => Object.keys(o)))];
    // Objects keyed by record ID are maps; their keys are account data.
    if (keys.length && keys.every(isId)) {
      schema.additionalProperties = inferSchema(objects.flatMap((o) => Object.values(o)), depth + 1);
    } else {
      schema.properties = Object.fromEntries(
        keys.map((key) => [
          key,
          inferSchema(objects.filter((o) => key in o).map((o) => o[key]), depth + 1),
        ]),
      );
      const required = keys.filter((key) => objects.every((o) => key in o));
      if (objects.length > 1 && required.length) schema.required = required;
    }
  }
  const items = samples.filter(Array.isArray).flat();
  if (types.includes("array")) schema.items = items.length ? inferSchema(items.slice(0, 50), depth + 1) : {};
  return schema;
}

const ID_KEY = /(^|_|-)(ids?|uuid|guid)$|(Id|Ids|ID|IDs|Uuid|UUID)$/;
export const isIdKey = (key: string) => ID_KEY.test(key);

/** A request example that is safe to commit: account IDs become placeholders. */
export function safeExample(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((item) => safeExample(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, safeExample(v, k)]));
  }
  if (isIdKey(key) && (typeof value === "string" || typeof value === "number") && String(value).length) {
    return `<${key}>`;
  }
  return redactJson(value, key);
}

/** Every ID-like value in a payload with the field it came from. */
export function collectIds(value: unknown, key = "", out = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) value.forEach((item) => collectIds(item, key, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectIds(v, k, out);
  } else if ((typeof value === "string" || typeof value === "number") && isIdKey(key)) {
    const text = String(value);
    // Tiny numbers collide by chance and would invent false dependencies.
    if (text.length >= 2 && !out.has(text)) out.set(text, key);
  }
  return out;
}
