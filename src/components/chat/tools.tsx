"use client";

import { useRenderTool } from "@copilotkit/react-core/v2";
import { Check, ChevronDown, CircleSlash, Search, TriangleAlert, ScrollText } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { VisibilityBadge } from "@/components/Badges.tsx";
import { useCatalog } from "@/lib/api.ts";

const parse = (result: string | undefined): Record<string, unknown> | null => {
  if (!result) return null;
  try {
    const value: unknown = JSON.parse(result);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

function Step({ icon, children, details }: { icon: ReactNode; children: ReactNode; details?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!details) return <div className="step">{icon}<span>{children}</span></div>;
  return (
    <div className="step-group">
      <button className="step" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}<span>{children}</span><ChevronDown aria-hidden className="chevron" />
      </button>
      {open && <div className="step-details">{details}</div>}
    </div>
  );
}

/** Draws each tool call as a readable step through CopilotKit's renderers. */
export function useToolViews() {
  const { data } = useCatalog();
  const find = (id: unknown) => data?.actions.find((a) => a.id === id);

  useRenderTool({
    name: "search_catalog",
    parameters: z.object({ query: z.string() }),
    render: ({ parameters, status, result }) => {
      const actions = (parse(result)?.actions ?? []) as { id: string; title: string }[];
      return (
        <Step
          icon={<Search aria-hidden />}
          details={actions.length ? <ul>{actions.map((a) => <li key={a.id}><Link href={`/catalog?action=${a.id}`}>{a.title}</Link></li>)}</ul> : undefined}
        >
          {status === "complete"
            ? `Searched the catalog for “${parameters.query}” and found ${actions.length === 0 ? "nothing" : actions.length}`
            : `Searching the catalog${parameters.query ? ` for “${parameters.query}”` : ""}`}
        </Step>
      );
    },
  }, [data]);

  useRenderTool({
    name: "get_action",
    parameters: z.object({ actionId: z.string() }),
    render: ({ parameters, status }) => (
      <Step icon={<ScrollText aria-hidden />}>
        {status === "complete" ? "Read how to use " : "Reading how to use "}
        {find(parameters.actionId) ? <Link href={`/catalog?action=${parameters.actionId}`}>{find(parameters.actionId)!.title}</Link> : "an action"}
      </Step>
    ),
  }, [data]);

  useRenderTool({
    name: "execute_action",
    parameters: z.object({ actionId: z.string(), path: z.unknown(), query: z.unknown(), body: z.unknown() }),
    render: ({ parameters, status, result }) => {
      const action = find(parameters.actionId);
      const outcome = parse(result);
      const title = action?.title ?? "Action";
      if (status !== "complete" || !outcome) return <Step icon={<span className="pulse" aria-hidden />}>{title}</Step>;
      const ok = outcome.ok === true;
      const declined = outcome.declined === true;
      const { actionId: _, ...sent } = parameters;
      return (
        <article className="result" data-tone={ok ? "ok" : declined ? "quiet" : "bad"}>
          <header>
            {ok ? <Check aria-hidden /> : declined ? <CircleSlash aria-hidden /> : <TriangleAlert aria-hidden />}
            <b>{title}</b>
            {action && <VisibilityBadge value={action.visibility} />}
          </header>
          {!ok && (
            <p>
              {declined ? "You did not approve this, so nothing was sent." : String(outcome.error ?? "It did not work.")}
              {Array.isArray(outcome.missing) && ` ${outcome.missing.join(", ")}`}
              {/sign in|session/i.test(String(outcome.error)) && !declined && <> <Link href="/connect">Open Vault</Link></>}
            </p>
          )}
          <details>
            <summary>What was sent and received</summary>
            <h4>Sent</h4><pre tabIndex={0}>{pretty(sent)}</pre>
            {outcome.data !== undefined && <><h4>Received</h4><pre tabIndex={0}>{pretty(outcome.data)}</pre></>}
          </details>
        </article>
      );
    },
  }, [data]);

  return { titleOf: (id: unknown) => find(id)?.title ?? null };
}

export const pretty = (value: unknown) => {
  const clean = value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined))
    : value;
  const text = JSON.stringify(clean, null, 2) ?? "";
  return text.length > 6000 ? `${text.slice(0, 6000)}\n…` : text;
};
