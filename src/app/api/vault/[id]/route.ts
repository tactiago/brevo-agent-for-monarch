import { z } from "zod";
import { setSetting } from "@/server/db.ts";
import { handle, NotFound } from "@/server/http/respond.ts";
import { verifyKey } from "@/server/llm/providers.ts";
import { connectApiKey } from "@/server/products/api-key.ts";
import { currentProduct } from "@/server/products/index.ts";
import { deleteSecret, saveSecret, secretStatus, type SecretId } from "@/server/vault/vault.ts";

type Context = { params: Promise<{ id: string }> };
const names: Record<string, SecretId> = { llm: "llm", "api-key": "product_api_key", session: "product_session" };

/** Write-only: there is deliberately no route that returns a saved value. */
export const PUT = handle(async (request: Request, { params }: Context) => {
  const { id } = await params;
  const { value } = z
    .object({ value: z.string().trim().min(1, "Paste a key first.").max(500, "This is too long to be a key.") })
    .parse(await request.json());
  if (id === "llm") {
    const { provider, models } = await verifyKey(value);
    saveSecret("llm", value, { provider, model: models[0]!, models: JSON.stringify(models.slice(0, 30)) });
    setSetting("model", models[0]!);
    return secretStatus("llm");
  }
  if (id === "api-key") {
    await connectApiKey(currentProduct(), value);
    return secretStatus("product_api_key");
  }
  throw new NotFound("Unknown vault item.");
});

export const DELETE = handle(async (_: Request, { params }: Context) => {
  const name = names[(await params).id];
  if (!name) throw new NotFound("Unknown vault item.");
  deleteSecret(name);
});
