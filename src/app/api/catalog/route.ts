import { listActions } from "@/server/catalog/store.ts";
import { currentProduct } from "@/server/products/index.ts";
import { handle } from "@/server/http/respond.ts";

export const dynamic = "force-dynamic";

/** Summaries only: full contracts add up to megabytes. */
export const GET = handle(() => ({
  actions: listActions(currentProduct().id).map((a) => ({
    id: a.id,
    title: a.title,
    description: a.description.slice(0, 200),
    category: a.category,
    visibility: a.visibility,
    access: a.access,
    risk: a.risk,
    deprecated: a.deprecated,
    method: a.request.method,
    path: a.request.path,
    replay: a.replay.status,
  })),
}));
