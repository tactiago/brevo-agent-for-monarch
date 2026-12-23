"use client";

import { Ban, Check, Monitor, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, useAppState, useThreadList, type Run, type RunEvent } from "@/lib/api.ts";

export function DiscoveryChat({ runId }: { runId: string }) {
  const router = useRouter();
  const { data: state, mutate } = useAppState();
  const threads = useThreadList();
  const [run, setRun] = useState<Run | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const after = useRef(0);
  const live = run?.status === "running";

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = true;
      try {
        const next = await api<{ run: Run; events: RunEvent[] }>(`/runs/${runId}/events?after=${after.current}`);
        if (!active) return;
        after.current = next.events.at(-1)?.seq ?? after.current;
        if (next.events.length) setEvents((old) => [...old, ...next.events.filter((e) => e.seq > (old.at(-1)?.seq ?? 0))]);
        setRun(next.run);
        setError(null);
        again = next.run.status === "running" || next.events.length === 500;
        if (!again) void mutate();
      } catch (cause) {
        if (active) setError((cause as Error).message);
      }
      if (active && again) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [runId, mutate]);

  async function again() {
    try {
      const { threadId } = await api<{ threadId: string }>("/runs", { method: "POST" });
      void threads.mutate();
      router.push(`/chat/${threadId}`);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  async function chat() {
    const { id } = await api<{ id: string }>("/threads", { method: "POST" });
    router.push(`/chat/${id}`);
  }

  const name = state?.product.name ?? "Brevo";
  const phase = events.findLast((e) => e.kind === "phase")?.message;
  const screen = events.findLast((e) => e.kind === "screen")?.message;
  const total = (run?.stats.publicActions ?? 0) + (run?.stats.privateActions ?? 0);

  return (
    <div className="chat">
      <div className="scroller">
        <div className="messages">
          <div className="intro">
            <h1>Hi, I’m your {name} agent.</h1>
            <p>I find out what people can do in {name}, including what its public API leaves out, and turn it into actions I can run for you.</p>
            {(!run || live) && <p>I’m building that catalog now. You can leave this page open or come back later.</p>}
          </div>

          {run && (
            <section className="run" data-status={run.status} aria-label="Discovery progress">
              <header>
                <p className="run-now" role="status">
                  {live ? <span className="pulse" aria-hidden /> : run.status === "failed" ? <TriangleAlert aria-hidden /> : <Check aria-hidden />}
                  <span>{live ? `${phase ?? "Getting ready"}…` : HEADLINE[run.status]}</span>
                </p>
                {live && (
                  <button className="button button-small button-quiet" aria-busy={stopping} onClick={async () => { setStopping(true); await api(`/runs/${runId}/stop`, { method: "POST" }).catch(() => undefined); }}>
                    {stopping ? "Stopping" : "Stop"}
                  </button>
                )}
              </header>
              {live && screen && <p className="muted run-screen">Looking at {screen}</p>}
              {run.error && <p className="error">{run.error}</p>}
              <p className="counts">
                <b>{run.stats.publicActions.toLocaleString("en")}</b> public, <b>{run.stats.privateActions.toLocaleString("en")}</b> private.{" "}
                {run.stats.screens > 0 && <>{run.stats.screens} {run.stats.screens === 1 ? "screen" : "screens"} visited, {run.stats.blocked} risky {run.stats.blocked === 1 ? "request" : "requests"} blocked. </>}
                {run.stats.tokens > 0 && <>{Intl.NumberFormat("en", { notation: "compact" }).format(run.stats.tokens)} tokens used.</>}
              </p>
              <details className="feed" open={live}>
                <summary>Activity</summary>
                <ol>
                  {events.filter((e) => e.kind !== "phase").slice(-60).reverse().map((e) => (
                    <li key={e.seq} data-kind={e.kind}>
                      {e.kind === "screen" ? <Monitor aria-hidden /> : e.kind === "blocked" ? <Ban aria-hidden /> : e.kind === "error" ? <TriangleAlert aria-hidden /> : e.kind === "action" ? <Check aria-hidden /> : <span className="tick" aria-hidden />}
                      <span>{e.message}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {run && !live && (
            <div className="after">
              <p>{run.status === "failed" ? `The catalog still has ${state?.catalog.total ?? total} actions you can use.` : `Your catalog is ready with ${state?.catalog.total ?? total} actions. Start a chat and ask for something.`}</p>
              <div className="actions">
                {run.status === "failed" && <button className="button button-primary" onClick={again}>Run it again</button>}
                <button className={`button ${run.status === "failed" ? "button-secondary" : "button-primary"}`} onClick={chat}>Start a chat</button>
                <Link className="button button-secondary" href="/catalog">See the catalog</Link>
                {run.status === "stopped" && <button className="button button-quiet" onClick={again}>Run it again</button>}
              </div>
              {!state?.vault.session.saved && <p className="muted">Private actions were left out because you are not signed in to {name}. <Link href="/connect">Sign in</Link></p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const HEADLINE: Record<Run["status"], string> = {
  running: "Working",
  completed: "Discovery finished",
  stopped: "You stopped the discovery. What it found is saved",
  failed: "Discovery could not finish",
};

