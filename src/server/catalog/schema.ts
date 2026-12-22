import { z } from "zod";

/** JSON Schema is kept as-is: narrowing it here would lose source detail. */
const jsonSchema = z.record(z.unknown());
export type JsonSchema = z.infer<typeof jsonSchema>;

export const visibilitySchema = z.enum(["public", "private", "both"]);
export const riskSchema = z.enum([
  "read",
  "write",
  "destructive",
  "sends",
  "billing",
  "access",
]);

export const catalogActionSchema = z.object({
  /** Stable, readable ID, e.g. "contacts.create_contact". */
  id: z.string().regex(/^[a-z0-9_]+\.[a-z0-9_]+$/),
  product: z.string(),
  title: z.string().min(1),
  description: z.string(),
  category: z.string(),
  visibility: visibilitySchema,
  /** What a caller needs: nothing, an API key, or a signed-in session. */
  access: z.enum(["none", "api_key", "session"]),
  risk: riskSchema,
  deprecated: z.boolean().default(false),
  request: z.object({
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
    baseUrl: z.string().url(),
    /** Path template with {placeholders}. */
    path: z.string().startsWith("/"),
    contentType: z.string().nullable(),
    /** Object with optional `path`, `query`, `headers` and `body` members. */
    inputSchema: jsonSchema,
    /** Constant, non-secret headers the endpoint needs. */
    fixedHeaders: z.record(z.string()).default({}),
    /** Session values to inject by reference, e.g. {"x-csrf": "cookie:csrf"}. */
    sessionHeaders: z.record(z.string()).default({}),
    examples: z.array(z.unknown()).default([]),
  }),
  response: z.object({
    success: z.array(
      z.object({
        status: z.string(),
        description: z.string(),
        schema: jsonSchema.nullable(),
        examples: z.array(z.unknown()).default([]),
      }),
    ),
    errors: z.array(
      z.object({
        status: z.string(),
        description: z.string(),
        schema: jsonSchema.nullable(),
      }),
    ),
  }),
  /** Where the IDs this action needs come from. */
  dependsOn: z
    .array(z.object({ field: z.string(), actionId: z.string() }))
    .default([]),
  /** Read action that independently confirms the effect. */
  verifyWith: z.string().nullable().default(null),
  evidence: z
    .array(
      z.object({
        source: z.enum(["docs", "capture"]),
        ref: z.string(),
        note: z.string().optional(),
        /** Redacted record of one observed exchange. Shapes, never values. */
        capture: z
          .object({
            at: z.string(),
            screen: z.string(),
            trigger: z.string().nullable(),
            request: z.object({
              method: z.string(),
              url: z.string(),
              headers: z.record(z.string()),
              body: z.unknown(),
            }),
            response: z.object({ status: z.number(), schema: jsonSchema.nullable() }).nullable(),
          })
          .optional(),
      }),
    )
    .min(1),
  replay: z
    .object({
      status: z.enum(["untested", "passed", "failed"]),
      at: z.string().nullable(),
      ref: z.string().nullable(),
      note: z.string().nullable(),
    })
    .default({ status: "untested", at: null, ref: null, note: null }),
});

export type CatalogAction = z.infer<typeof catalogActionSchema>;
export type Risk = z.infer<typeof riskSchema>;

export const catalogFileSchema = z.object({
  product: z.string(),
  generatedAt: z.string(),
  source: z.string(),
  actions: z.array(catalogActionSchema),
});

export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
