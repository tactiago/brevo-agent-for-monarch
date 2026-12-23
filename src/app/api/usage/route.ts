import { handle } from "@/server/http/respond.ts";
import { usageReport } from "@/server/usage.ts";

export const dynamic = "force-dynamic";

export const GET = handle(() => usageReport());
