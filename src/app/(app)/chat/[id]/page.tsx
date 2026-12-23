import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Chat } from "@/components/chat/Chat.tsx";
import { DiscoveryChat } from "@/components/discovery/DiscoveryChat.tsx";
import { getThread } from "@/server/threads.ts";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: getThread((await params).id)?.title ?? "Chat" };
}

export default async function ChatPage({ params }: Props) {
  const thread = getThread((await params).id);
  if (!thread) redirect("/");
  if (thread.kind === "discovery") {
    const [first] = thread.messages as { runId: string }[];
    return <DiscoveryChat key={thread.id} runId={first!.runId} />;
  }
  return <Chat key={thread.id} threadId={thread.id} title={thread.title} initialMessages={thread.messages as never} />;
}
