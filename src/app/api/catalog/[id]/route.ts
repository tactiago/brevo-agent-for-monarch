import { getAction } from "@/server/catalog/store.ts";
import { handle, NotFound } from "@/server/http/respond.ts";

export const GET = handle(async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
  const action = getAction((await params).id);
  if (!action) throw new NotFound("This action is not in the catalog.");
  return action;
});
