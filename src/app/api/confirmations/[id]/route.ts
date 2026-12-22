import { z } from "zod";
import { decideConfirmation } from "@/server/agent/confirmations.ts";
import { handle, NotFound } from "@/server/http/respond.ts";

export const POST = handle(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { approved } = z.object({ approved: z.boolean() }).parse(await request.json());
  if (!decideConfirmation((await params).id, approved)) throw new NotFound("This request was already decided or expired.");
});
