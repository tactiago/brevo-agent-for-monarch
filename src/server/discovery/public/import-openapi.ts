import { classifyRisk } from "../../catalog/risk.ts";
import {
  catalogActionSchema,
  slug,
  type CatalogAction,
  type JsonSchema,
} from "../../catalog/schema.ts";

type Node = Record<string, unknown>;
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function lookup(doc: Node, ref: string): unknown {
  return ref
    .replace(/^#\//, "")
    .split("/")
    .map((part) => decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>((node, key) => (isNode(node) ? node[key] : undefined), doc);
}

/**
 * Inlines `$ref`s so an action is self-contained. Recursive schemas keep a
 * local `$ref` into `$defs`, because inlining them would never end.
 */
function inline(doc: Node, value: unknown): JsonSchema {
  const defs: Node = {};
  const visit = (node: unknown, stack: string[]): unknown => {
    if (Array.isArray(node)) return node.map((item) => visit(item, stack));
    if (!isNode(node)) return node;
    if (typeof node.$ref === "string") {
      const ref = node.$ref;
      const name = ref.split("/").pop() ?? ref;
      if (stack.includes(ref)) {
        if (!(name in defs)) {
          defs[name] = {};
          defs[name] = visit(lookup(doc, ref), [ref]);
        }
        return { $ref: `#/$defs/${name}` };
      }
      const target = lookup(doc, ref);
      if (target === undefined) throw new Error(`Unresolved reference: ${ref}`);
      return visit(target, [...stack, ref]);
    }
    return Object.fromEntries(
      Object.entries(node).map(([key, inner]) => [key, visit(inner, stack)]),
    );
  };
  const result = visit(value, []) as JsonSchema;
  return Object.keys(defs).length ? { ...result, $defs: defs } : result;
}

function examplesOf(media: Node): unknown[] {
  const named = isNode(media.examples)
    ? Object.values(media.examples).map((e) =>
        isNode(e) && "value" in e ? e.value : e,
      )
    : [];
  return media.example === undefined ? named : [media.example, ...named];
}

function firstMedia(content: unknown): [string, Node] | null {
  if (!isNode(content)) return null;
  const entries = Object.entries(content).filter(
    (entry): entry is [string, Node] => isNode(entry[1]),
  );
  return (
    entries.find(([type]) => type.includes("json")) ?? entries[0] ?? null
  );
}

function buildInput(doc: Node, params: Node[], op: Node) {
  const groups: Record<string, { properties: Node; required: string[] }> = {};
  for (const param of params) {
    const where = String(param.in) === "header" ? "headers" : String(param.in);
    const name = String(param.name);
    const group = (groups[where] ??= { properties: {}, required: [] });
    const { name: _n, in: _i, required: _r, schema, ...rest } = param;
    // Keep style/explode/example next to the schema: they change the encoding.
    group.properties[name] = {
      ...(isNode(schema) ? inline(doc, schema) : {}),
      ...rest,
    };
    if (param.required || where === "path") group.required.push(name);
  }
  const properties: Node = {};
  const required: string[] = [];
  for (const [where, group] of Object.entries(groups)) {
    properties[where] = {
      type: "object",
      properties: group.properties,
      required: group.required,
    };
    if (group.required.length) required.push(where);
  }

  let contentType: string | null = null;
  let examples: unknown[] = [];
  const body = op.requestBody
    ? (inline(doc, op.requestBody) as Node)
    : null;
  const media = firstMedia(body?.content);
  if (body && media) {
    contentType = media[0];
    examples = examplesOf(media[1]);
    const schema = isNode(media[1].schema) ? media[1].schema : {};
    properties.body =
      body.description && !schema.description
        ? { ...schema, description: body.description }
        : schema;
    if (body.required) required.push("body");
  }
  return {
    contentType,
    examples,
    inputSchema: { type: "object", properties, required } as JsonSchema,
  };
}

function buildResponse(doc: Node, responses: unknown): CatalogAction["response"] {
  const success: CatalogAction["response"]["success"] = [];
  const errors: CatalogAction["response"]["errors"] = [];
  for (const [status, raw] of Object.entries(isNode(responses) ? responses : {})) {
    const response = inline(doc, raw) as Node;
    const media = firstMedia(response.content);
    const base = {
      status,
      description: String(response.description ?? ""),
      schema: media && isNode(media[1].schema) ? media[1].schema : null,
    };
    if (/^[23]/.test(status)) {
      success.push({ ...base, examples: media ? examplesOf(media[1]) : [] });
    } else {
      errors.push(base);
    }
  }
  return { success, errors };
}

export function importOpenApi(
  source: unknown,
  options: { product: string; sourceUrl: string },
): CatalogAction[] {
  if (!isNode(source) || !isNode(source.paths)) {
    throw new Error("Not an OpenAPI document: `paths` is missing.");
  }
  const servers = Array.isArray(source.servers) ? source.servers : [];
  const baseUrl = isNode(servers[0]) ? String(servers[0].url) : "";
  const used = new Set<string>();
  const actions: CatalogAction[] = [];

  for (const [path, item] of Object.entries(source.paths)) {
    if (!isNode(item)) continue;
    for (const method of METHODS) {
      const op = item[method];
      if (!isNode(op)) continue;

      const params = new Map<string, Node>();
      for (const list of [item.parameters, op.parameters]) {
        for (const raw of Array.isArray(list) ? list : []) {
          const param = isNode(raw) && raw.$ref ? lookup(source, String(raw.$ref)) : raw;
          if (isNode(param)) params.set(`${param.in}:${param.name}`, param);
        }
      }

      const category = String((Array.isArray(op.tags) && op.tags[0]) || "General");
      const title = String(op.summary ?? op.operationId ?? `${method} ${path}`).trim();
      const base = `${slug(category)}.${slug(String(op.operationId ?? title))}`;
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
      used.add(id);

      const verb = method.toUpperCase() as CatalogAction["request"]["method"];
      const input = buildInput(source, [...params.values()], op);
      actions.push(
        catalogActionSchema.parse({
          id,
          product: options.product,
          title,
          description: String(op.description ?? "").trim(),
          category,
          visibility: "public",
          access: "api_key",
          risk: classifyRisk({ method: verb, path, title }),
          deprecated: op.deprecated === true,
          request: { method: verb, baseUrl, path, ...input },
          response: buildResponse(source, op.responses),
          evidence: [
            {
              source: "docs",
              ref: options.sourceUrl,
              note: `${verb} ${path}`,
            },
          ],
        }),
      );
    }
  }
  linkDependencies(actions);
  return actions;
}

/**
 * Links each path parameter to the list action of its collection, e.g.
 * `/contacts/lists/{listId}` needs an ID from `GET /contacts/lists`.
 */
export function linkDependencies(actions: CatalogAction[]): void {
  const reads = new Map(
    actions
      .filter((a) => a.request.method === "GET")
      .map((a) => [a.request.baseUrl + a.request.path, a]),
  );
  for (const action of actions) {
    const segments = action.request.path.split("/");
    action.dependsOn = segments.flatMap((segment, index) => {
      const name = /^\{(.+)\}$/.exec(segment)?.[1];
      if (!name) return [];
      const parent = reads.get(
        action.request.baseUrl + segments.slice(0, index).join("/"),
      );
      return parent && parent.id !== action.id
        ? [{ field: `path.${name}`, actionId: parent.id }]
        : [];
    });
    if (action.request.method === "GET") continue;
    const own = reads.get(action.request.baseUrl + action.request.path);
    const child = actions.find(
      (a) =>
        a.request.method === "GET" &&
        a.request.baseUrl === action.request.baseUrl &&
        a.request.path.startsWith(`${action.request.path}/{`) &&
        a.request.path.split("/").length === segments.length + 1,
    );
    action.verifyWith =
      (action.request.method === "POST" ? (child ?? own) : own)?.id ?? null;
  }
}
