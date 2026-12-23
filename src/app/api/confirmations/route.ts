import { pendingConfirmations } from "@/server/agent/confirmations.ts";
import { getAction } from "@/server/catalog/store.ts";
import { handle } from "@/server/http/respond.ts";

export const dynamic = "force-dynamic";
export const GET = handle((request: Request) => ({
  confirmations: pendingConfirmations(new URL(request.url).searchParams.get("threadId") ?? "").map((c) => ({
    ...c,
    title: getAction(c.actionId)?.title ?? c.actionId,
    risk: getAction(c.actionId)?.risk ?? "write",
  })),
}));
