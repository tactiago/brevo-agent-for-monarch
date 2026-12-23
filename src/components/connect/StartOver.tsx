"use client";

import { useEffect, useRef, useState } from "react";
import { announceErased, api, type AppState } from "@/lib/api.ts";

/** Erases everything on this computer, after one clear question. */
export function StartOver({ state }: { state: AppState }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const { name } = state.product;

  useEffect(() => {
    if (!asking) return;
    keep.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [asking]);
  useEffect(() => { if (error) panel.current?.scrollIntoView({ block: "nearest" }); }, [error]);

  function close() {
    setAsking(false);
    setError(null);
    requestAnimationFrame(() => opener.current?.focus());
  }

  async function erase() {
    setBusy(true);
    setError(null);
    try {
      await api("/reset", { method: "POST" });
      announceErased();
      // A full load, so nothing kept in memory survives either.
      window.location.assign("/");
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="start-over" aria-labelledby="start-over">
      <h2 id="start-over">Start over</h2>
      <p className="muted">Erases everything this app saved on this computer and opens the first setup step again.</p>
      {!asking && <button ref={opener} className="button button-secondary" onClick={() => setAsking(true)}>Start over</button>}
      {asking && (
        <div ref={panel} className="approval erase" role="alertdialog" aria-labelledby="erase-title" aria-describedby="erase-text" onKeyDown={(event) => event.key === "Escape" && !busy && close()}>
          <h3 id="erase-title">Erase everything?</h3>
          <div id="erase-text">
            <p>This can’t be undone. It erases:</p>
            <ul>
              <li>Your keys, your {name} sign-in and the chosen product</li>
              <li>All chats and the record of what the agent did</li>
              <li>Discoveries, test results and the actions found on this computer</li>
            </ul>
            <p>{state.latestRun?.status === "running" ? "The discovery running now will stop, and so will any chat reply in progress." : "Any chat reply in progress will stop."}</p>
            <p className="muted">Nothing changes in your {name} account. Your keys also keep working until you delete them in {name} and at your model provider.</p>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button ref={keep} className="button button-secondary" onClick={close} disabled={busy}>Keep everything</button>
            <button className="button button-danger" onClick={erase} aria-busy={busy}>Erase everything</button>
          </div>
        </div>
      )}
    </section>
  );
}
