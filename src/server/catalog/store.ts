import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db, getSetting, now, setSetting } from "../db.ts";
import { catalogActionSchema, catalogFileSchema, type CatalogAction } from "./schema.ts";

export function upsertActions(actions: CatalogAction[]): void {
  const statement = db().prepare(
    `INSERT INTO actions(id, product, visibility, category, risk, json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET visibility = excluded.visibility,
       category = excluded.category, risk = excluded.risk, json = excluded.json,
       updated_at = excluded.updated_at`,
  );
  db().exec("BEGIN");
  try {
    for (const action of actions) {
      const a = catalogActionSchema.parse(action);
      statement.run(a.id, a.product, a.visibility, a.category, a.risk, JSON.stringify(a), now());
    }
    db().exec("COMMIT");
  } catch (error) {
    db().exec("ROLLBACK");
    throw error;
  }
  cache = null;
}

/** Loads the versioned catalog when its files changed since the last start. */
export function seedCatalog(product = "brevo"): void {
  const dir = resolve(/* turbopackIgnore: true */ "catalog", product);
  if (!existsSync(dir)) return;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    const parsed = catalogFileSchema.safeParse(JSON.parse(readFileSync(join(dir, file), "utf8")));
    if (!parsed.success) continue;
    const key = `seed:${product}/${file}`;
    if (getSetting(key) === parsed.data.generatedAt) continue;
    upsertActions(parsed.data.actions);
    setSetting(key, parsed.data.generatedAt);
  }
}

let cache: CatalogAction[] | null = null;
let seeded = false;

export function listActions(product?: string): CatalogAction[] {
  if (!seeded) {
    seeded = true;
    seedCatalog();
  }
  // Other module instances (route handlers, scripts) may have written.
  const version = String(
    db().prepare("SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') AS v FROM actions").get()!.v,
  );
  if (!cache || version !== cacheVersion) {
    cache = db()
      .prepare("SELECT json FROM actions ORDER BY category, id")
      .all()
      .map((row) => JSON.parse(String(row.json)) as CatalogAction);
    cacheVersion = version;
  }
  return product ? cache.filter((a) => a.product === product) : cache;
}
let cacheVersion = "";

export function getAction(id: string): CatalogAction | null {
  return listActions().find((a) => a.id === id) ?? null;
}

/** `public` and `private` include actions labeled `both`; `both` keeps that label only. */
function matchesVisibility(action: string, filter?: string): boolean {
  if (!filter) return true;
  if (filter === "public") return action === "public" || action === "both";
  if (filter === "private") return action === "private" || action === "both";
  return action === filter;
}

const STOP = new Set(
  "a an and the to of in on for with my me i him her it them this that is are be all please add new do can you from by into".split(" "),
);

/** Public titles say "Get"; private titles and people often say "List" or "Show". */
const ALIAS: Record<string, string[]> = { get: ["list"], list: ["get"], show: ["get", "list"] };

function tokens(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1)
    .map((word) => word.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1"));
}

/**
 * Small weighted BM25-style search. Embeddings would need a third key; with a
 * few hundred short, well-named actions, lexical search is enough and testable.
 */
export function searchActions(
  query: string,
  filter: { product?: string; visibility?: string; limit?: number } = {},
): CatalogAction[] {
  const actions = listActions(filter.product).filter((a) => matchesVisibility(a.visibility, filter.visibility));
  const raw = [...new Set(tokens(query))].filter((t) => !STOP.has(t) || t === "add");
  const terms = [...new Set([...raw, ...raw.flatMap((term) => ALIAS[term] ?? [])])];
  if (!raw.length) return actions.slice(0, filter.limit ?? 10);
  const docs = actions.map((action) => ({
    action,
    title: tokens(`${action.title} ${action.category}`),
    meta: tokens(`${action.id} ${action.category} ${action.request.path}`),
    body: tokens(action.description.slice(0, 600)),
  }));
  const idf = new Map(
    terms.map((term) => {
      const hits = docs.filter((d) => d.title.includes(term) || d.meta.includes(term) || d.body.includes(term)).length;
      return [term, Math.log(1 + (docs.length - hits + 0.5) / (hits + 0.5))];
    }),
  );
  return docs
    .map(({ action, title, meta, body }) => {
      let score = 0;
      for (const term of terms) {
        const weight = idf.get(term)! * (raw.includes(term) ? 1 : 0.55);
        if (title.includes(term)) score += (4 * weight) / (1 + title.length / 8);
        if (meta.includes(term)) score += (1.5 * weight) / (1 + meta.length / 16);
        if (body.includes(term)) score += (0.7 * weight) / (1 + body.length / 60);
      }
      if (action.replay.status === "passed") score *= 1.05;
      if (action.replay.status === "failed" || action.deprecated) score *= 0.8;
      return { action, score };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, filter.limit ?? 10)
    .map((hit) => hit.action);
}
