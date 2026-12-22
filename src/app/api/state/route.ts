import { listActions } from "@/server/catalog/store.ts";
import { getSetting } from "@/server/db.ts";
import { closeDeadRuns } from "@/server/discovery/engine.ts";
import { signInState } from "@/server/discovery/sign-in.ts";
import { latestRun } from "@/server/discovery/runs.ts";
import { handle } from "@/server/http/respond.ts";
import { currentProduct } from "@/server/products/index.ts";
import { secretStatus } from "@/server/vault/vault.ts";

export const dynamic = "force-dynamic";

export const GET = handle(() => {
  closeDeadRuns();
  const product = currentProduct();
  const llm = secretStatus("llm");
  const actions = listActions(product.id);
  return {
    product: {
      id: product.id,
      name: product.name,
      appUrl: product.appUrl,
      apiKey: product.apiKey && { label: product.apiKey.label, helpUrl: product.apiKey.helpUrl },
    },
    vault: { llm, apiKey: secretStatus("product_api_key"), session: secretStatus("product_session") },
    model: getSetting("model") ?? llm.meta.model ?? null,
    signIn: signInState(),
    catalog: {
      total: actions.length,
      public: actions.filter((a) => a.visibility === "public").length,
      private: actions.filter((a) => a.visibility !== "public").length,
      verified: actions.filter((a) => a.replay.status === "passed").length,
    },
    latestRun: latestRun(),
  };
});
