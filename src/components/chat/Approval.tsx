"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { RiskBadge } from "@/components/Badges.tsx";
import { api, type ActionSummary } from "@/lib/api.ts";
import { pretty } from "./tools.tsx";

type Pending = { id: string; title: string; reason: string; risk: ActionSummary["risk"]; input: unknown };

/** The decision goes straight to the server; the model is not involved. */
export function Approval({ threadId, onWaiting }: { threadId: string; onWaiting: (waiting: boolean) => void }) {
  const { data, mutate } = useSWR<{ confirmations: Pending[] }>(`/confirmations?threadId=${threadId}`, (path: string) => api(path), {
    refreshInterval: 500,
    dedupingInterval: 200,
  });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<"yes" | "no" | null>(null);
  const pending = data?.confirmations[0];
  const box = useRef<HTMLElement>(null);
  useEffect(() => onWaiting(!!pending), [pending, onWaiting]);
  useEffect(() => { setSending(null); setError(null); if (pending) box.current?.focus(); }, [pending?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pending) return null;

  async function decide(approved: boolean) {
    setSending(approved ? "yes" : "no");
    try {
      await api(`/confirmations/${pending!.id}`, { method: "POST", body: { approved } });
      await mutate();
    } catch (cause) {
      setError((cause as Error).message);
      setSending(null);
    }
  }
  return (
    <section className="approval" ref={box} tabIndex={-1} role="alertdialog" aria-labelledby="approval-title" aria-describedby="approval-reason">
      <header><h3 id="approval-title">{pending.title}?</h3><RiskBadge value={pending.risk} /></header>
      <p id="approval-reason">{pending.reason} Check what will be sent before you approve.</p>
      <pre tabIndex={0}>{pretty(pending.input)}</pre>
      <div className="actions">
        <button className="button button-secondary" onClick={() => decide(false)} disabled={!!sending} aria-busy={sending === "no"}>Don’t run</button>
        <button className={`button ${pending.risk === "destructive" ? "button-danger" : "button-primary"}`} onClick={() => decide(true)} disabled={sending === "no"} aria-busy={sending === "yes"}>Approve & run</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
