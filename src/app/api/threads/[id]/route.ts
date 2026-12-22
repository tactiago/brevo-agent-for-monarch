import { z } from "zod";
import { handle, NotFound } from "@/server/http/respond.ts";
import { deleteThread, getThread, saveThread } from "@/server/threads.ts";

type Context = { params: Promise<{ id: string }> };

export const GET = handle(async (_: Request, { params }: Context) => {
  const thread = getThread((await params).id);
  if (!thread) throw new NotFound("This chat does not exist.");
  return thread;
});
export const PATCH = handle(async (request: Request, { params }: Context) => {
  const patch = z
    .object({ title: z.string().trim().min(1).max(120).optional(), messages: z.array(z.unknown()).max(2000).optional() })
    .parse(await request.json());
  if (!saveThread((await params).id, patch)) throw new NotFound("This chat does not exist.");
});
export const DELETE = handle(async (_: Request, { params }: Context) => deleteThread((await params).id));
