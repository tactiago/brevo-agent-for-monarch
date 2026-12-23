import { redirect } from "next/navigation";
import { openEmptyChat } from "@/server/threads.ts";
import { secretStatus } from "@/server/vault/vault.ts";

export const dynamic = "force-dynamic";

export default function Home() {
  redirect(secretStatus("llm").saved ? `/chat/${openEmptyChat().id}` : "/connect");
}
