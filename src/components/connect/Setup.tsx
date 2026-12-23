"use client";

/** First run: one question per screen until the app has what it needs. */
import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAppState, type AppState } from "@/lib/api.ts";
import { ApiKeyField, FoundMethods, KeyLimits, LlmKeyField, ProductField, SignIn, useStartDiscovery, type Found } from "./fields.tsx";

type Step = "model" | "product" | "key" | "sign-in" | "ready";

const stepsFor = (state: AppState): Step[] => ["model", "product", ...(state.product.apiKey ? (["key"] as const) : []), "sign-in"];

const isDone = (step: Step, { vault, product }: AppState): boolean =>
  ({ model: vault.llm.saved, product: product.chosen, key: vault.apiKey.saved, "sign-in": vault.session.saved, ready: false })[step];

export function Setup() {
  const router = useRouter();
  const asked = useSearchParams().get("step");
  const { data: state, error, mutate } = useAppState(2000);

  const steps = state ? stepsFor(state) : [];
  // The address can ask for a finished step, never for one past what is missing.
  const missing = state ? steps.findIndex((step) => !isDone(step, state)) : -1;
  const reach = missing === -1 || steps[missing] === "sign-in" ? steps.length : missing;
  const wanted = asked === "ready" ? steps.length : steps.indexOf(asked as Step);
  const index = wanted === -1 ? (missing === -1 ? steps.length : missing) : Math.min(wanted, reach);
  const step: Step = steps[index] ?? "ready";

  // Pins the step, so a save seen in the background never changes the screen under the person.
  const loaded = !!state;
  useEffect(() => {
    if (loaded && asked !== step) router.replace(`/start?step=${step}`);
  }, [loaded, asked, step, router]);

  if (!state) {
    return (
      <Frame>
        {error
          ? <div className="setup-body" role="alert"><h1>We can’t reach the app</h1><p className="muted">{(error as Error).message}</p><button className="button button-primary" onClick={() => mutate()}>Try again</button></div>
          : <p className="muted setup-body" role="status">Loading…</p>}
      </Frame>
    );
  }

  const go = (to: number) => router.push(`/start?step=${steps[to] ?? "ready"}`);

  return (
    <Frame progress={{ index, total: steps.length }}>
      <StepScreen key={step} step={step} state={state} refresh={() => mutate()} onNext={() => go(index + 1)} onBack={index ? () => go(index - 1) : undefined} />
    </Frame>
  );
}

function Frame({ progress, children }: { progress?: { index: number; total: number }; children: ReactNode }) {
  const label = progress && (progress.index < progress.total ? `Step ${progress.index + 1} of ${progress.total}` : "All set");
  return (
    <div className="setup">
      <header className="setup-head">
        <div><span className="brand" translate="no">Brevo Agent</span><span className="muted">{label ?? "\u00a0"}</span></div>
        <div className="progress" role="progressbar" aria-label="Setup" aria-valuemin={0} aria-valuemax={progress?.total ?? 1} aria-valuenow={progress?.index ?? 0} aria-valuetext={label ?? "Loading…"}>
          <i style={{ transform: `scaleX(${progress ? (progress.index + 1) / (progress.total + 1) : 0})` }} />
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

type ScreenProps = { step: Step; state: AppState; refresh: () => Promise<unknown>; onNext: () => void; onBack?: () => void };

function StepScreen({ step, state, refresh, onNext, onBack }: ScreenProps) {
  const { product, vault } = state;
  const [found, setFound] = useState<Found | null>(null);
  const [edited, setEdited] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  // Moves keyboard and screen reader users to the new step.
  useEffect(() => title.current?.focus(), []);

  // The sign-in finishes in another window, so the step moves on by itself.
  const signedInBefore = useRef(vault.session.saved);
  useEffect(() => {
    if (step !== "sign-in" || !vault.session.saved || signedInBefore.current) return;
    signedInBefore.current = true;
    onNext();
  });

  const savedThenNext = async () => { await refresh(); onNext(); };
  const next = <button type="button" className="button button-primary" onClick={onNext}>Continue</button>;

  const screens: Record<Step, { title: string; text: string; body: ReactNode; help?: ReactNode; skip?: boolean }> = {
    model: {
      title: "Add a language model key",
      text: "It runs the chat. Use a key from Anthropic, OpenAI or Google. It stays encrypted on this computer.",
      body: <><LlmKeyField state={state} onDone={savedThenNext} primary />{vault.llm.saved && next}</>,
      help: <KeyLimits title="Need help?" />,
    },
    product: {
      title: "Choose the product",
      text: "We open its sign-in page to see how people get in.",
      body: (
        <>
          <ProductField address={product.address} onFound={(result) => { setFound(result); setEdited(false); void refresh(); }} onEdit={() => { setFound(null); setEdited(true); }} primary>
            {found || (product.chosen && !edited) ? next : undefined}
          </ProductField>
          {found && <FoundMethods product={found} />}
        </>
      ),
    },
    key: {
      title: `Add your ${product.name} API key`,
      text: `It lets the agent run ${product.name}’s public actions.`,
      body: (
        <>
          {!vault.apiKey.saved && <a className="setup-link" href={product.apiKey?.helpUrl} target="_blank" rel="noreferrer">Create a key in {product.name}<ExternalLink aria-hidden /></a>}
          <ApiKeyField state={state} onDone={savedThenNext} primary />
          {vault.apiKey.saved && next}
        </>
      ),
      help: <details className="limits"><summary>Need help?</summary><p className="muted">{product.apiKey?.help}</p></details>,
    },
    "sign-in": {
      title: `Sign in to ${product.name}`,
      text: "It lets the agent run private actions too. Your password is never seen or stored.",
      body: <><SignIn state={state} onChange={() => void refresh()} primary />{vault.session.saved && next}</>,
      skip: !vault.session.saved && state.signIn.status !== "waiting" && state.signIn.status !== "checking",
    },
    ready: {
      title: "You’re ready",
      text: [
        state.catalog.total ? `The agent already knows ${state.catalog.total.toLocaleString("en")} actions in ${product.name}.` : `The agent has no actions for ${product.name} yet.`,
        vault.session.saved ? "" : "Sign in later, in Vault, to add private ones.",
      ].join(" ").trim(),
      body: <Ready state={state} />,
    },
  };
  const screen = screens[step];
  return (
    <div className="setup-body">
      <h1 ref={title} tabIndex={-1}>{screen.title}</h1>
      <p className="muted">{screen.text}</p>
      <div className="setup-fields">{screen.body}</div>
      {screen.help}
      <div className="setup-nav">
        {onBack && <button className="button button-quiet" onClick={onBack}><ArrowLeft aria-hidden />Back</button>}
        {screen.skip && <button className="button button-quiet" onClick={onNext}>Skip for now</button>}
      </div>
    </div>
  );
}

function Ready({ state }: { state: AppState }) {
  const { start, starting, startError } = useStartDiscovery();
  const running = state.latestRun?.status === "running";
  return (
    <>
      <Link className="button button-primary" href="/">Open the chat</Link>
      {state.vault.session.saved && (
        <>
          <button className="button button-secondary" onClick={start} disabled={running} aria-busy={starting}>{running ? "Discovery is running" : "Look for more actions"}</button>
          <p className="help">Looks around {state.product.name} with test items only. It never sends, deletes or buys anything.</p>
        </>
      )}
      {startError && <p className="error" role="alert">{startError}</p>}
    </>
  );
}
