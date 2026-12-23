"use client";

import { ArrowLeft, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { ReplayBadge, RiskBadge, VisibilityBadge } from "@/components/Badges.tsx";
import { pretty } from "@/components/chat/tools.tsx";
import { api, plain, useAppState, useCatalog, useThreadList, type ActionSummary } from "@/lib/api.ts";
import type { CatalogAction } from "@/server/catalog/schema.ts";

const FILTERS = [["all", "All"], ["public", "Public"], ["private", "Private"], ["both", "Public & private"], ["verified", "Verified"]] as const;

export function Catalog() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, error } = useCatalog();
  const { data: state } = useAppState(3000);
  const threads = useThreadList();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const search = useDeferredValue(query);
  const filter = params.get("show") ?? "all";
  const selected = params.get("action");
  const running = state?.latestRun?.status === "running";

  const go = (changes: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    router[replace ? "replace" : "push"](`/catalog${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const actions = data?.actions ?? [];
  const inFilter = (a: ActionSummary, name: string) => name === "all" || (name === "verified" ? a.replay === "passed" : a.visibility === name);
  const matches = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return actions.filter((a) => {
      const text = `${a.title} ${a.category} ${a.description} ${a.path}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [data, search]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = [...Map.groupBy(matches.filter((a) => inFilter(a, filter)), (a) => a.category)];
  const count = groups.reduce((sum, [, list]) => sum + list.length, 0);

  async function start() {
    setStarting(true);
    setStartError(null);
    try {
      const { threadId } = await api<{ threadId: string }>("/runs", { method: "POST" });
      void threads.mutate();
      router.push(`/chat/${threadId}`);
    } catch (cause) {
      setStartError((cause as Error).message);
      setStarting(false);
    }
  }

  if (selected) return <Detail id={selected} onBack={() => go({ action: null })} />;
  return (
    <div className="page">
      <header className="page-head page-head-split">
        <div>
          <h1>Catalog</h1>
          <p className="muted">Everything the agent can do in {state?.product.name ?? "Brevo"}. Chats pick their actions from here.</p>
        </div>
        <div>
          <button id="discover" className="button button-secondary" onClick={start} disabled={running} aria-busy={starting}>{running ? "Discovery is running" : "Search for new actions"}</button>
          {startError && <p className="error" role="alert">{startError}</p>}
        </div>
      </header>

      <div className="tools">
        <label className="search">
          <Search aria-hidden />
          <input className="field" type="search" name="q" aria-label="Search actions" placeholder="Search, for example “create contact”…" value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)} onBlur={() => query !== (params.get("q") ?? "") && go({ q: query || null }, true)} />
        </label>
        <div className="filters" role="group" aria-label="Show">
          {FILTERS.map(([id, label]) => (
            <button key={id} className="filter" aria-pressed={filter === id} onClick={() => go({ show: id === "all" ? null : id, q: query || null }, true)}>
              {label} <span>{data ? matches.filter((a) => inFilter(a, id)).length : ""}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <p className="error" role="alert">{(error as Error).message}</p>}
      {!data && !error && <div className="skeleton" aria-busy="true" aria-label="Loading the catalog">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</div>}
      {data && <p className="visually-hidden" role="status">{count} actions</p>}
      {data && !count && (
        <div className="empty">
          {(filter === "private" || filter === "both") && !query ? (
            <><h2>No {filter === "both" ? "shared" : "private"} actions yet</h2><p>{state?.vault.session.saved ? "Search for new actions to find what signed-in people can do." : `Sign in to ${state?.product.name ?? "Brevo"} in Vault, then search for new actions.`}</p></>
          ) : filter === "verified" && !query ? (
            <><h2>Nothing verified yet</h2><p>An action is verified after a fresh agent runs it and a separate read confirms the result.</p></>
          ) : (
            <><h2>No actions match</h2><p>Try fewer or different words.</p><button className="button button-secondary" onClick={() => { setQuery(""); go({ q: null, show: null }, true); }}>Clear search</button></>
          )}
        </div>
      )}
      {groups.map(([category, list]) => (
        <section key={category} className="group">
          <h2>{category} <span>{list.length}</span></h2>
          <ul>
            {list.map((a) => (
              <li key={a.id}>
                <a href={`/catalog?action=${a.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go({ action: a.id, q: query || null }); }}>
                  <span className="group-text"><b>{a.title}</b><small>{plain(a.description)}</small></span>
                  <span className="badges"><RiskBadge value={a.risk} />{a.replay !== "untested" && <ReplayBadge value={a.replay} />}<VisibilityBadge value={a.visibility} /></span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const ACCESS = { none: "Nothing", api_key: "The API key saved in Vault", session: "Your saved sign-in" };

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: a, error } = useSWR(`/catalog/${id}`, (path: string) => api<CatalogAction>(path));
  const catalog = useCatalog();
  const titleOf = (other: string) => catalog.data?.actions.find((x) => x.id === other)?.title ?? other;
  useEffect(() => { document.getElementById("main")?.scrollTo(0, 0); }, [id]);
  const back = <button className="button button-quiet button-small back" onClick={onBack}><ArrowLeft aria-hidden />Catalog</button>;
  if (error) return <div className="page page-narrow">{back}<p className="error" role="alert">{(error as Error).message}</p></div>;
  if (!a) return <div className="page page-narrow" aria-busy="true">{back}<p className="muted">Loading…</p></div>;
  return (
    <article className="page page-narrow detail">
      {back}
      <h1>{a.title}</h1>
      <div className="badges"><VisibilityBadge value={a.visibility} /><RiskBadge value={a.risk} /><ReplayBadge value={a.replay.status} />{a.deprecated && <span className="badge badge-warn">Being retired</span>}</div>
      <p>{plain(a.description) || "The documentation has no description for this action."}</p>
      <dl>
        <div><dt>Needs</dt><dd>{ACCESS[a.access]}</dd></div>
        <div><dt>Call</dt><dd><code translate="no">{a.request.method} {a.request.baseUrl}{a.request.path}</code></dd></div>
        <div><dt>Agent ID</dt><dd><code translate="no">{a.id}</code></dd></div>
        {a.dependsOn.length > 0 && <div><dt>Gets IDs from</dt><dd><ul>{a.dependsOn.map((d) => <li key={d.field}><code>{d.field.split(".").pop()}</code> from <a href={`/catalog?action=${d.actionId}`}>{titleOf(d.actionId)}</a></li>)}</ul></dd></div>}
        {a.verifyWith && <div><dt>Checked with</dt><dd><a href={`/catalog?action=${a.verifyWith}`}>{titleOf(a.verifyWith)}</a></dd></div>}
      </dl>
      <section>
        <h2>Evidence</h2>
        {a.replay.status !== "untested" && <p>{a.replay.note} {a.replay.at && <time dateTime={a.replay.at}>{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(a.replay.at))}</time>}</p>}
        {a.evidence.map((e, i) => (
          <div key={i} className="evidence">
            {e.source === "docs" ? <p>{/^https?:/.test(e.ref) ? <a href={e.ref} target="_blank" rel="noreferrer">Official documentation</a> : <>Same business action as <a href={`/catalog?action=${e.ref}`}>{titleOf(e.ref)}</a></>}</p> : <p>{e.note}</p>}
            {e.capture && <details><summary>See the capture, with secrets removed</summary><pre tabIndex={0}>{pretty(e.capture)}</pre></details>}
          </div>
        ))}
      </section>
      <section>
        <h2>Contract</h2>
        <details><summary>Input</summary><pre tabIndex={0}>{pretty(a.request.inputSchema)}</pre></details>
        {a.request.examples.length > 0 && <details><summary>Example</summary><pre tabIndex={0}>{pretty(a.request.examples[0])}</pre></details>}
        <details><summary>Response</summary>{a.response.success.length ? <pre tabIndex={0}>{pretty(a.response.success.map(({ status, description, schema }) => ({ status, description, schema })))}</pre> : <p className="muted">Not observed. This request was blocked before it was sent.</p>}</details>
      </section>
    </article>
  );
}
