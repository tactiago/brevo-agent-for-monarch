/**
 * Measures the catalog against the product's own help center. The articles
 * never guide discovery: they are an outside list of what people can do.
 *   pnpm coverage
 */
import { generateObject } from "ai";
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { currentModel } from "../src/server/agent/run.ts";
import { searchActions } from "../src/server/catalog/store.ts";
import { createModel } from "../src/server/llm/providers.ts";
import { currentProduct } from "../src/server/products/index.ts";

const product = currentProduct();
if (!product.helpCenterApi) throw new Error(`${product.name} has no known help center.`);
const { provider, model: modelId, apiKey } = currentModel();
const model = createModel(provider, modelId, apiKey);

type Article = { title: string; html_url: string; draft: boolean };
const articles: Article[] = [];
for (let next: string | null = `${product.helpCenterApi}?per_page=100`; next; ) {
  const page = (await (await fetch(next)).json()) as { articles: Article[]; next_page: string | null };
  articles.push(...page.articles.filter((a) => !a.draft));
  next = page.next_page;
}
console.log(`${articles.length} articles`);

const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const tasks: { task: string; article: string }[] = [];
for (const batch of chunk(articles, 60)) {
  const { object } = await generateObject({
    model,
    schema: z.object({ tasks: z.array(z.object({ index: z.number().int(), task: z.string().describe("Verb and object, e.g. Create a segment") })) }),
    system: "From help article titles, list the ones that teach one concrete action a signed-in person does inside the product. Skip concepts, troubleshooting, pricing, legal texts, and setup done on other websites or plugins.",
    prompt: JSON.stringify(batch.map((a, index) => ({ index, title: a.title }))),
  });
  for (const { index, task } of object.tasks) if (batch[index]) tasks.push({ task, article: batch[index].html_url });
}

const rows: { task: string; article: string; action: string | null }[] = [];
for (const batch of chunk(tasks, 25)) {
  const items = batch.map(({ task }, index) => ({ index, task, candidates: searchActions(task, { product: product.id, limit: 8 }).map((a) => ({ id: a.id, title: a.title })) }));
  const { object } = await generateObject({
    model,
    schema: z.object({ matches: z.array(z.object({ index: z.number().int(), action: z.string().nullable() })) }),
    system: "For each task, pick the candidate action that performs it, or null. Reading something is not the same as creating or changing it. When unsure, answer null.",
    prompt: JSON.stringify(items),
  });
  batch.forEach((row, index) => {
    const picked = object.matches.find((m) => m.index === index)?.action ?? null;
    rows.push({ ...row, action: items[index]!.candidates.some((c) => c.id === picked) ? picked : null });
  });
  console.log(`${rows.length}/${tasks.length}`);
}
const covered = rows.filter((r) => r.action).length;
const summary = { at: new Date().toISOString(), model: modelId, articles: articles.length, tasks: rows.length, covered, share: Number((covered / rows.length).toFixed(3)) };
writeFileSync(`catalog/${product.id}/coverage.json`, `${JSON.stringify({ summary, gaps: rows.filter((r) => !r.action), covered: rows.filter((r) => r.action) }, null, 1)}\n`);
console.log(summary);
