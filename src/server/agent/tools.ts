import { tool } from "ai";
import { z } from "zod";
import { confirmationReason } from "../catalog/risk.ts";
import type { CatalogAction } from "../catalog/schema.ts";
import { getAction, searchActions } from "../catalog/store.ts";
import type { ProductProfile } from "../products/types.ts";
import type { Approver } from "./confirmations.ts";
import { executeAction, InputError, missingFields, type ActionInput } from "./executor.ts";

const summary = (a: CatalogAction) => ({
  id: a.id,
  title: a.title,
  description: a.description.replace(/\s+/g, " ").slice(0, 220),
  visibility: a.visibility,
  access: a.access,
  risk: a.risk,
  replay: a.replay.status,
  ...(a.deprecated ? { deprecated: true } : {}),
});

const MAX_DETAIL_CHARS = 30_000;

/** Drops the bulkiest documentation first when an action is unusually large. */
export function actionDetail(a: CatalogAction): unknown {
  const full = {
    ...summary(a),
    description: a.description,
    method: a.request.method,
    path: a.request.path,
    input: a.request.inputSchema,
    inputExamples: a.request.examples.slice(0, 2),
    response: a.response.success.map(({ status, description, schema }) => ({ status, description, schema })),
    errors: a.response.errors.map(({ status, description }) => ({ status, description })),
    dependsOn: a.dependsOn,
    verifyWith: a.verifyWith,
  };
  if (JSON.stringify(full).length <= MAX_DETAIL_CHARS) return full;
  return { ...full, response: full.response.map(({ status, description }) => ({ status, description })) };
}

export function createTools(context: {
  product: ProductProfile;
  threadId: string;
  approve: Approver;
  /** Extra rule for unattended runs. A returned text refuses the call. */
  guard?: (action: CatalogAction, input: ActionInput) => string | null;
  fetch?: typeof fetch;
}) {
  const find = (id: string) => {
    const action = getAction(id);
    return action?.product === context.product.id ? action : null;
  };
  return {
    search_catalog: tool({
      description:
        "Search the action catalog. Use short English keywords for the thing and the verb, e.g. 'create segment'. Leave visibility empty to search public and private actions. Use public or private only when the person asked for that kind. 'both' means the same as leaving it empty. Returns action IDs with a summary.",
      inputSchema: z.object({
        query: z.string().min(1),
        visibility: z.enum(["public", "private", "both"]).optional(),
      }),
      execute: async ({ query, visibility }) => {
        // Models pass "both" to mean the whole catalog. The label "both" is only
        // for actions that exist in the public API and in the signed-in app.
        const scope = visibility === "both" ? undefined : visibility;
        const actions = searchActions(query, { product: context.product.id, visibility: scope, limit: 8 }).map(summary);
        return actions.length
          ? { actions }
          : { actions, hint: "Nothing matched. Try a synonym, a broader word, or search again without visibility." };
      },
    }),
    get_action: tool({
      description:
        "Get the full contract of one action: input schema, examples, response and where its IDs come from. Always call this before execute_action.",
      inputSchema: z.object({ actionId: z.string() }),
      execute: async ({ actionId }) => {
        const action = find(actionId);
        return action
          ? actionDetail(action)
          : { error: "No action has this ID.", similar: searchActions(actionId, { product: context.product.id, limit: 3 }).map((a) => a.id) };
      },
    }),
    execute_action: tool({
      description:
        "Run one catalog action. Input has optional path, query and body objects that follow the action's input schema. Risky actions pause here while the person approves them, so do not ask for approval in text.",
      inputSchema: z.object({
        actionId: z.string(),
        path: z.record(z.unknown()).optional(),
        query: z.record(z.unknown()).optional(),
        headers: z.record(z.unknown()).optional(),
        body: z.unknown().optional(),
      }),
      execute: async ({ actionId, ...rest }, { abortSignal }) => {
        const action = find(actionId);
        if (!action) return { ok: false, error: "No action has this ID. Use search_catalog." };
        // Some models send the body as a JSON string.
        const input = { ...rest };
        if (typeof input.body === "string" && action.request.contentType?.includes("json")) {
          try {
            input.body = JSON.parse(input.body);
          } catch {
            return { ok: false, error: "body must be a JSON object." };
          }
        }
        const missing = missingFields(action, input);
        if (missing.length) return { ok: false, error: "Missing required fields:", missing };
        const refused = context.guard?.(action, input);
        if (refused) return { ok: false, error: `Refused: ${refused}` };
        const reason = confirmationReason(action, input);
        if (reason) {
          const approved = await context.approve({
            threadId: context.threadId,
            actionId,
            input,
            reason,
            signal: abortSignal,
          });
          if (!approved) return { ok: false, declined: true, error: "The person did not approve this action. Do not retry it." };
        }
        try {
          return await executeAction(action, input, context);
        } catch (error) {
          if (error instanceof InputError) return { ok: false, error: error.message };
          throw error;
        }
      },
    }),
  };
}
