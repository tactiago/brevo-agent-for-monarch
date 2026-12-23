/**
 * Imports the official spec and compares the result with the source, field by
 * field, so a silent loss in the importer is caught. Writes the catalog file.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { importOpenApi } from "../src/server/discovery/public/import-openapi.ts";
import { brevo } from "../src/server/products/brevo.ts";

const url = brevo.openApiUrl!;
const source = parse(await (await fetch(url)).text()) as any;
const actions = importOpenApi(source, { product: brevo.id, sourceUrl: url });
const problems: string[] = [];

/** Follows refs lazily and counts described fields on both sides. */
function fields(node: any, doc: any, path = "", seen: string[] = []): string[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => fields(n, doc, `${path}[${i}]`, seen));
  if (!node || typeof node !== "object") return [`${path}=${JSON.stringify(node)}`];
  if (typeof node.$ref === "string") {
    if (seen.includes(node.$ref) || node.$ref.startsWith("#/$defs/")) return [`${path}=recursive`];
    const target = node.$ref.replace("#/", "").split("/").reduce((n: any, k: string) => n?.[k], doc);
    return fields(target, doc, path, [...seen, node.$ref]);
  }
  return Object.entries(node)
    .filter(([key]) => key !== "$defs")
    .flatMap(([key, value]) => fields(value, doc, `${path}.${key}`, seen));
}

let compared = 0;
function same(label: string, expected: any, actual: any) {
  const want = fields(expected ?? {}, source);
  const have = new Set(fields(actual ?? {}, actual));
  compared += want.length;
  const missing = want.filter((field) => !have.has(field));
  if (missing.length) problems.push(`${label}: lost ${missing.length}, e.g. ${missing[0]}`);
}

let operations = 0;
for (const [path, item] of Object.entries<any>(source.paths)) {
  for (const method of ["get", "post", "put", "patch", "delete"]) {
    const op = item[method];
    if (!op) continue;
    operations++;
    const label = `${method.toUpperCase()} ${path}`;
    const action = actions.find(
      (a) => a.request.path === path && a.request.method === method.toUpperCase(),
    );
    if (!action) {
      problems.push(`${label}: missing`);
      continue;
    }
    const input = action.request.inputSchema.properties as any;
    for (const param of [...(item.parameters ?? []), ...(op.parameters ?? [])]) {
      const where = param.in === "header" ? "headers" : param.in;
      same(`${label} param ${param.name}`, param.schema, input[where]?.properties[param.name]);
      if (param.description && !input[where]?.properties[param.name]?.description)
        problems.push(`${label} param ${param.name}: description lost`);
      if (param.required && !input[where]?.required.includes(param.name))
        problems.push(`${label} param ${param.name}: required flag lost`);
    }
    const media = Object.entries<any>(op.requestBody?.content ?? {});
    if (media.length > 1) problems.push(`${label}: ${media.length} request content types`);
    if (media[0]) same(`${label} body`, media[0][1].schema, input.body);
    for (const [status, raw] of Object.entries<any>(op.responses ?? {})) {
      const response = raw.$ref
        ? raw.$ref.replace("#/", "").split("/").reduce((n: any, k: string) => n?.[k], source)
        : raw;
      const got = [...action.response.success, ...action.response.errors].find((r) => r.status === status);
      if (!got) problems.push(`${label} ${status}: response lost`);
      else same(`${label} ${status}`, Object.values<any>(response.content ?? {})[0]?.schema, got.schema);
    }
  }
}

console.log({ operations, imported: actions.length, valuesCompared: compared, problems: problems.length });
for (const problem of problems.slice(0, 30)) console.log(" -", problem);
const tally = (key: (a: (typeof actions)[number]) => string) =>
  actions.reduce<Record<string, number>>((acc, a) => ({ ...acc, [key(a)]: (acc[key(a)] ?? 0) + 1 }), {});
console.log("risk", tally((a) => a.risk));
if (process.argv.includes("--list-risk"))
  for (const a of actions.filter((x) => x.risk !== "read"))
    console.log(a.risk.padEnd(12), a.request.method.padEnd(6), a.request.path, "|", a.title);

if (problems.length) process.exit(1);
if (!process.argv.includes("--write")) process.exit(0);
// Resets the replay marks: run `pnpm catalog:export` to write those.
mkdirSync("catalog/brevo", { recursive: true });
writeFileSync(
  "catalog/brevo/public.json",
  `${JSON.stringify({ product: brevo.id, generatedAt: new Date().toISOString(), source: url, actions }, null, 1)}\n`,
);
console.log("wrote catalog/brevo/public.json");
