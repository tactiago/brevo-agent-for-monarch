import { handle } from "@/server/http/respond.ts";
import { eraseEverything } from "@/server/reset.ts";

export const POST = handle(() => eraseEverything());
