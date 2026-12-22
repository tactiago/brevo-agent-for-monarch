import { getRun, runEvents } from "@/server/discovery/runs.ts";
import { handle, NotFound } from "@/server/http/respond.ts";

export const GET = handle(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  // Read before the events, so "finished" is never reported ahead of them.
  const run = getRun(id);
  if (!run) throw new NotFound("This discovery run does not exist.");
  const after = Number(new URL(request.url).searchParams.get("after") ?? 0) || 0;
  return { run, events: runEvents(id, after) };
});
