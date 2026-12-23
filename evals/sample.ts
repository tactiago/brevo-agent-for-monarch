type Schema = { type?: string | string[]; enum?: unknown[]; example?: unknown; default?: unknown; properties?: Record<string, Schema>; items?: Schema; oneOf?: Schema[]; anyOf?: Schema[]; allOf?: Schema[] };

/** Smallest value that fits a schema, preferring what the docs show. */
export function sample(raw: unknown, depth = 0): unknown {
  const schema = (raw ?? {}) as Schema;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  if (depth > 6) return null;
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((s) => sample(s, depth + 1)));
  const option = schema.oneOf?.[0] ?? schema.anyOf?.[0];
  if (option) return sample(option, depth + 1);
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "object" || schema.properties) return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, value]) => [key, sample(value, depth + 1)]));
  if (type === "array") return schema.items ? [sample(schema.items, depth + 1)] : [];
  if (type === "integer" || type === "number") return 1;
  if (type === "boolean") return false;
  return "text";
}
