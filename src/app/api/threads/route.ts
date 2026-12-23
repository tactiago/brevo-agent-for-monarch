import { handle } from "@/server/http/respond.ts";
import { createThread, listThreads } from "@/server/threads.ts";

export const dynamic = "force-dynamic";
export const GET = handle(() => ({ threads: listThreads() }));
export const POST = handle(() => createThread("chat", "New chat"));
