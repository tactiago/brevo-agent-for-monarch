import { z } from "zod";
import { setSetting } from "@/server/db.ts";
import { handle } from "@/server/http/respond.ts";
import { KeyError } from "@/server/llm/providers.ts";
import { secretStatus } from "@/server/vault/vault.ts";

export const PATCH = handle(async (request: Request) => {
  const { model } = z.object({ model: z.string() }).parse(await request.json());
  const models = JSON.parse(String(secretStatus("llm").meta.models ?? "[]")) as string[];
  if (!models.includes(model)) throw new KeyError("This model is not available for your key.");
  setSetting("model", model);
});
