import {
  BuiltInAgent,
  convertMessagesToVercelAISDKMessages,
  CopilotRuntime,
  createCopilotRuntimeHandler,
} from "@copilotkit/runtime/v2";
import { askPerson } from "@/server/agent/confirmations.ts";
import { runAgent } from "@/server/agent/run.ts";
import { currentProduct } from "@/server/products/index.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

const runtime = new CopilotRuntime({
  agents: () => ({
    default: new BuiltInAgent({
      type: "aisdk",
      factory: ({ input, abortSignal }) =>
        runAgent({
          product: currentProduct(),
          messages: convertMessagesToVercelAISDKMessages(input.messages),
          threadId: input.threadId,
          approve: askPerson,
          abortSignal,
          frontendTools: input.tools,
          context: input.context,
        }),
    }),
  }),
  openGenerativeUI: true,
});

const handler = createCopilotRuntimeHandler({ runtime, basePath: "/api/copilotkit" });
const serve = (request: Request) => handler(request);

export { serve as GET, serve as POST, serve as PUT, serve as PATCH, serve as DELETE };
