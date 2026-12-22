import { stopDiscovery } from "@/server/discovery/engine.ts";
import { handle } from "@/server/http/respond.ts";

export const POST = handle(async (_: Request, { params }: { params: Promise<{ id: string }> }) => ({
  stopped: stopDiscovery((await params).id),
}));
