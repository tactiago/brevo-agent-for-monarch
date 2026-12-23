"use client";

import Link from "next/link";
import { useUsage, type TokenCounts, type TraceRow } from "@/lib/api.ts";

const n = (value: number) => value.toLocaleString("en");

const when = (iso: string) =>
  new Date(iso).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const duration = (ms: number | null) => {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
};

export function Usage() {
  const { data, error } = useUsage();
  const empty = data && !data.totals.runs && !data.discovery.runs;

  return (
    <div className="page">
      <header className="page-head">
        <h1>Usage</h1>
        <p className="muted">Token use on this computer. Chat traces and discovery are counted separately. Nothing is sent to LangSmith.</p>
      </header>

      {error && <p className="error" role="alert">{(error as Error).message}</p>}
      {!data && !error && <div className="skeleton" aria-busy="true" aria-label="Loading usage">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>}

      {empty && (
        <div className="empty">
          <h2>No usage yet</h2>
          <p>Start a chat or search for new actions. Token counts appear here after a run finishes.</p>
          <Link className="button button-secondary" href="/">Open chat</Link>
        </div>
      )}

      {data && !empty && (
        <>
          <p className="usage-summary counts">
            <b>{n(data.totals.runs)}</b> chat {data.totals.runs === 1 ? "run" : "runs"}
            {" · "}
            <b>{n(data.totals.total)}</b> tokens
            {" · "}
            <b>{n(data.totals.input)}</b> in
            {" · "}
            <b>{n(data.totals.output)}</b> out
            {" · "}
            <b>{n(data.totals.cacheRead)}</b> read from cache
            {" · "}
            <b>{n(data.totals.reasoning)}</b> reasoning
          </p>

          <section className="usage-block">
            <h2>By model</h2>
            {data.byModel.length ? (
              <>
                <ModelChart rows={data.byModel} />
                <TokenTable
                  caption="Chat token use by model"
                  rows={data.byModel.map((row) => ({ key: row.model, label: row.model, runs: row.runs, tokens: row }))}
                />
              </>
            ) : (
              <p className="muted">No chat runs yet.</p>
            )}
          </section>

          <section className="usage-block">
            <h2>Discovery</h2>
            <p className="counts">
              <b>{n(data.discovery.runs)}</b> {data.discovery.runs === 1 ? "run" : "runs"}
              {" · "}
              <b>{n(data.discovery.tokens)}</b> tokens
            </p>
            <p className="muted">Discovery stores one token total per run, without a split by model or cache.</p>
          </section>

          <section className="usage-block">
            <h2>Traces <span>{data.traces.length}</span></h2>
            {data.traces.length ? <TraceTable traces={data.traces} /> : <p className="muted">No chat traces yet.</p>}
          </section>
        </>
      )}
    </div>
  );
}

function ModelChart({ rows }: { rows: { model: string; total: number }[] }) {
  const max = Math.max(...rows.map((row) => row.total), 0);
  return (
    <figure className="usage-chart">
      <figcaption className="visually-hidden">Chat tokens by model</figcaption>
      <ul>
        {rows.map((row) => {
          const share = max > 0 ? (row.total / max) * 100 : 0;
          return (
            <li key={row.model}>
              <span className="usage-chart-name" translate="no" title={row.model}>{row.model}</span>
              <span className="usage-chart-track" aria-hidden="true">
                <span className="usage-chart-bar" style={{ width: `${share}%` }} />
              </span>
              <span className="usage-chart-value">{n(row.total)}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

function TokenTable({ caption, rows }: { caption: string; rows: { key: string; label: string; runs: number; tokens: TokenCounts }[] }) {
  return (
    <div className="usage-table">
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Runs</th>
            <th scope="col">Tokens</th>
            <th scope="col">Input</th>
            <th scope="col">Output</th>
            <th scope="col">Cache read</th>
            <th scope="col">Cache write</th>
            <th scope="col">Reasoning</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row" translate="no">{row.label}</th>
              <td>{n(row.runs)}</td>
              <td>{n(row.tokens.total)}</td>
              <td>{n(row.tokens.input)}</td>
              <td>{n(row.tokens.output)}</td>
              <td>{n(row.tokens.cacheRead)}</td>
              <td>{n(row.tokens.cacheWrite)}</td>
              <td>{n(row.tokens.reasoning)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TraceTable({ traces }: { traces: TraceRow[] }) {
  return (
    <div className="usage-table">
      <table>
        <caption className="visually-hidden">Chat traces</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th className="usage-chat" scope="col">Chat</th>
            <th className="usage-model" scope="col">Model</th>
            <th scope="col">Duration</th>
            <th scope="col">Tokens</th>
            <th scope="col">Input</th>
            <th scope="col">Output</th>
            <th scope="col">Cache read</th>
            <th scope="col">Reasoning</th>
            <th className="usage-steps" scope="col">Steps</th>
            <th scope="col">Finish</th>
          </tr>
        </thead>
        <tbody>
          {traces.map((trace) => (
            <tr key={trace.id}>
              <td>{when(trace.at)}</td>
              <td className="usage-chat" title={trace.threadTitle ?? undefined}>
                {trace.threadId && trace.threadTitle ? <Link href={`/chat/${trace.threadId}`}>{trace.threadTitle}</Link> : "Chat deleted"}
              </td>
              <th scope="row" translate="no">{trace.model ?? "unknown"}</th>
              <td>{duration(trace.durationMs)}</td>
              <td>{n(trace.tokens.total)}</td>
              <td>{n(trace.tokens.input)}</td>
              <td>{n(trace.tokens.output)}</td>
              <td>{n(trace.tokens.cacheRead)}</td>
              <td>{n(trace.tokens.reasoning)}</td>
              <td className="usage-steps" title={trace.steps.length ? trace.steps.join(" → ") : undefined}>{trace.steps.length ? trace.steps.join(" → ") : "—"}</td>
              <td>{trace.finishReason ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
