"use client";

import type { Message } from "@ag-ui/core";
import { useAgent, useCopilotKit, useRenderActivityMessage, useRenderToolCall } from "@copilotkit/react-core/v2";
import { ArrowDown, RotateCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, useAppState, useThreadList } from "@/lib/api.ts";
import { isSpendLimit, SPEND_LIMIT_MESSAGE } from "@/lib/llm-errors.ts";
import { Approval } from "./Approval.tsx";
import { Composer } from "./Composer.tsx";
import { Markdown } from "./Markdown.tsx";
import { useToolViews } from "./tools.tsx";

const IDEAS = [
  "Create a contact for Eduardo (eduardo@example.com) and add him to the Newsletter list",
  "Show my contact lists and how many people are in each",
  "Create a segment for contacts who joined this month",
];

type ToolCall = { id: string; function: { name: string; arguments: string } };
const textOf = (message: Message): string => (typeof message.content === "string" ? message.content : "");
const callsOf = (message: Message): ToolCall[] => ("toolCalls" in message && (message.toolCalls as ToolCall[])) || [];

export function Chat(props: { threadId: string; title: string; initialMessages: Message[] }) {
  const { threadId } = props;
  const { copilotkit } = useCopilotKit();
  const { agent, isReady } = useAgent({ agentId: `chat-${threadId}`, runtimeAgentId: "default", threadId, throttleMs: 40 });
  const { data: state } = useAppState();
  const threads = useThreadList();
  const { titleOf } = useToolViews();
  const renderTool = useRenderToolCall();
  const { renderActivityMessage } = useRenderActivityMessage();
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [draft, setDraft] = useState("");
  const titled = useRef(props.title !== "New chat");

  // The agent object is replaced once the runtime connects, so load it again.
  useEffect(() => {
    if (!agent.messages.length && props.initialMessages.length) agent.setMessages(props.initialMessages);
  }, [agent, props.initialMessages]);

  const messages = agent.messages.length ? agent.messages : props.initialMessages;
  const running = sending || agent.isRunning;

  const save = useCallback(
    async (title?: string) => {
      await api(`/threads/${threadId}`, { method: "PATCH", body: { messages: agent.messages, ...(title ? { title } : {}) } }).catch(() => undefined);
      void threads.mutate();
    },
    [agent, threadId, threads],
  );

  const run = useCallback(async () => {
    setError(null);
    setSending(true);
    const unsubscribe = agent.subscribe({
      onRunErrorEvent: ({ event }) => setError(event.message || "The agent stopped unexpectedly."),
      onRunFailed: ({ error: cause }) => setError(cause.message),
    });
    try {
      await copilotkit.runAgent({ agent });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      unsubscribe.unsubscribe();
      setSending(false);
      setWaiting(false);
      await save();
    }
  }, [agent, copilotkit, save]);

  const send = useCallback(
    async (text: string) => {
      // The conversation view mounts a new composer, which would start with the used idea.
      setDraft("");
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: text });
      const title = titled.current ? undefined : shorten(text);
      titled.current = true;
      void save(title);
      await run();
    },
    [agent, run, save],
  );

  const retry = () => {
    // Drops the unfinished answer; a tool call without a result breaks the next run.
    const last = agent.messages.findLastIndex((m) => m.role === "user");
    agent.setMessages(agent.messages.slice(0, last + 1));
    void run();
  };

  const results = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of messages) if (m.role === "tool") map.set((m as { toolCallId: string }).toolCallId, m);
    return map;
  }, [messages]);

  const status = running && !waiting ? phase(messages, results, titleOf) : null;
  const { scroller, atEnd, toEnd } = useStickToEnd(messages, status);

  if (!messages.length) {
    return (
      <div className="chat chat-new">
        <div className="welcome">
          <h1>What should we do in {state?.product.name ?? "Brevo"}?</h1>
          <p className="muted">Ask in your own words. The agent picks from the <Link href="/catalog">catalog</Link>, does it and checks the result.</p>
          <Composer running={running || !isReady} draft={draft} placeholder={`Ask for something in ${state?.product.name ?? "Brevo"}…`} onSend={send} onStop={() => undefined} />
          <ul className="ideas">
            {IDEAS.map((idea) => (
              <li key={idea}><button onClick={() => { setDraft(""); queueMicrotask(() => setDraft(idea)); }}>{idea}</button></li>
            ))}
          </ul>
          <SetupNote state={state} />
        </div>
      </div>
    );
  }
  return (
    <div className="chat">
      <div className="scroller" ref={scroller}>
        <div className="messages" role="log" aria-label="Conversation">
          {messages.map((message) => {
            if (message.role === "user") return <div key={message.id} className="bubble">{textOf(message)}</div>;
            if (message.role === "activity") return <div key={message.id} className="answer chart">{renderActivityMessage(message)}</div>;
            if (message.role !== "assistant") return null;
            const text = textOf(message);
            return (
              <div key={message.id} className="answer">
                {text && <Markdown text={text} />}
                {callsOf(message).map((toolCall) => (
                  <div key={toolCall.id}>{renderTool({ toolCall: { ...toolCall, type: "function" }, toolMessage: results.get(toolCall.id) as never })}</div>
                ))}
              </div>
            );
          })}
          {running && <Approval threadId={threadId} onWaiting={setWaiting} />}
          {status && <p className="phase" role="status"><span className="pulse" aria-hidden /><span key={status} className="phase-text">{status}…</span></p>}
          {!running && error && (
            <div className="failure" role="alert">
              <p>{friendly(error)}</p>
              <button className="button button-small button-secondary" onClick={retry}><RotateCw aria-hidden />Try again</button>
            </div>
          )}
        </div>
      </div>
      <div className="dock">
        {!atEnd && <button className="icon-button to-end" aria-label="Go to the latest message" onClick={toEnd}><ArrowDown aria-hidden /></button>}
        <Composer running={running} draft={draft} placeholder="Ask for something else…" onSend={send} onStop={() => copilotkit.stopAgent({ agent })} />
      </div>
    </div>
  );
}

function SetupNote({ state }: { state: ReturnType<typeof useAppState>["data"] }) {
  if (!state) return null;
  const { vault, product } = state;
  const missing = !vault.llm.saved
    ? "Add a language model key to start chatting."
    : !vault.apiKey.saved && !vault.session.saved
      ? `Connect ${product.name} so the agent can act on your account.`
      : !vault.session.saved
        ? "Private actions need you to sign in."
        : !vault.apiKey.saved && product.apiKey
          ? `Public actions need your ${product.apiKey.label}.`
          : null;
  return missing ? <p className="setup-note">{missing} <Link href="/connect">Open Vault</Link></p> : null;
}

/** Says what is really happening, read from the last thing the agent did. */
function phase(messages: readonly Message[], results: Map<string, Message>, titleOf: (id: unknown) => string | null): string | null {
  const last = messages.at(-1);
  if (!last || last.role === "user") return "Planning next steps";
  if (last.role === "reasoning") return "Thinking";
  if (last.role === "activity") return "Drawing the chart";
  if (last.role === "tool") {
    const call = messages.flatMap(callsOf).find((c) => c.id === (last as { toolCallId: string }).toolCallId);
    if (call?.function.name === "generateSandboxedUi") return "Drawing the chart";
    return call?.function.name === "execute_action" ? "Checking the result" : "Thinking";
  }
  const open = callsOf(last).find((call) => !results.has(call.id));
  if (!open) return textOf(last) ? null : "Thinking";
  if (open.function.name === "search_catalog") return "Searching the catalog";
  if (open.function.name === "get_action") return "Reading the instructions";
  if (open.function.name === "generateSandboxedUi") return "Drawing the chart";
  const id = open.function.arguments.match(/"actionId"\s*:\s*"([^"]+)"/)?.[1];
  return titleOf(id) ? `Running “${titleOf(id)}”` : "Preparing the action";
}

const shorten = (text: string) => (text.length > 56 ? `${text.slice(0, 55).replace(/\s+\S*$/, "")}…` : text);

function friendly(message: string): string {
  if (/abort/i.test(message)) return "Stopped. What was already done stays done.";
  if (isSpendLimit(message)) return SPEND_LIMIT_MESSAGE;
  if (/credit|quota|billing/i.test(message)) return "Your language model account is out of credit. Add credit with the provider, or replace the key in Vault.";
  if (/rate.?limit|429|overloaded/i.test(message)) return "The language model is busy right now. Wait a moment and try again.";
  if (/401|403|api.?key|unauthorized|authentication/i.test(message)) return "The language model rejected your key. It may have expired. Replace it in Vault, then try again.";
  if (/Vault/.test(message)) return message;
  return "The agent stopped before finishing. If it was changing something, check whether it was applied before you try again.";
}

function useStickToEnd(...watch: unknown[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [atEnd, setAtEnd] = useState(true);
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const update = () => {
      stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
      setAtEnd(stick.current);
    };
    node.addEventListener("scroll", update, { passive: true });
    return () => node.removeEventListener("scroll", update);
  });
  useEffect(() => {
    if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, watch); // eslint-disable-line react-hooks/exhaustive-deps
  const toEnd = () => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  return { scroller, atEnd, toEnd };
}
