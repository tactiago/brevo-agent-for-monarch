import { startDiscovery } from "@/server/discovery/engine.ts";
import { latestRun } from "@/server/discovery/runs.ts";
import { handle } from "@/server/http/respond.ts";
import { currentProduct } from "@/server/products/index.ts";
import { createThread } from "@/server/threads.ts";

export const GET = handle(() => ({ run: latestRun() }));

/** Each run gets its own chat, where its progress is shown. */
export const POST = handle(() => {
  const product = currentProduct();
  const run = startDiscovery(product);
  const thread = createThread("discovery", `${product.name} discovery`, [{ runId: run.id }]);
  return { runId: run.id, threadId: thread.id };
});
