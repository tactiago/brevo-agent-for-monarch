import { redirect } from "next/navigation";
import { isSetUp } from "@/server/products/index.ts";
import { openEmptyChat } from "@/server/threads.ts";

export const dynamic = "force-dynamic";

export default function Home() {
  redirect(isSetUp() ? `/chat/${openEmptyChat().id}` : "/start");
}
