"use client";

import { ArrowRight, ExternalLink } from "lucide-react";
import { useState } from "react";
import { useAppState } from "@/lib/api.ts";
import { ApiKeyField, FoundMethods, KeyLimits, LlmKeyField, ModelPicker, ProductField, SignIn, useStartDiscovery, type Found } from "./fields.tsx";
import { StartOver } from "./StartOver.tsx";

export function Connect() {
  const { data: state, error, mutate } = useAppState(2000);
  const [product, setProduct] = useState<Found | null>(null);
  const { start, starting, startError } = useStartDiscovery();

  if (error) return <div className="page page-narrow"><p className="error" role="alert">{(error as Error).message}</p></div>;
  if (!state) return <div className="page page-narrow" aria-busy="true"><p className="muted">Loading…</p></div>;
  const { vault } = state;
  const running = state.latestRun?.status === "running";

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <h1>Vault</h1>
        <p className="muted">
          Keys and your sign-in are encrypted on this computer. Saved values are never shown again, not even to the agent.
        </p>
      </header>

      <div className="connect">
        <section aria-labelledby="llm">
          <h2 id="llm">Language model</h2>
          <p className="muted">Runs the chat and the discovery. Use a key from Anthropic, OpenAI or Google.</p>
          <KeyLimits />
          <LlmKeyField state={state} onDone={() => mutate()} />
          {vault.llm.saved && <ModelPicker model={state.model} models={JSON.parse(String(vault.llm.meta.models ?? "[]"))} onDone={() => mutate()} />}
        </section>

        <section aria-labelledby="product">
          <h2 id="product">Product</h2>
          <p className="muted">The agent finds out how people sign in there.</p>
          <ProductField address={state.product.address} onFound={(found) => { setProduct(found); void mutate(); }} />
          {product && <FoundMethods product={product} />}
        </section>

        {state.product.apiKey && (
          <section aria-labelledby="key">
            <h2 id="key">{state.product.name} API key</h2>
            <p className="muted">
              Lets the agent run public actions. Create a key under API keys, not SMTP, and choose the shortest expiry, 7 days.{" "}
              <a href={state.product.apiKey.helpUrl} target="_blank" rel="noreferrer">Open {state.product.name} API keys<ExternalLink aria-hidden /></a>
            </p>
            <ApiKeyField state={state} onDone={() => mutate()} />
          </section>
        )}

        <section aria-labelledby="session">
          <h2 id="session">{state.product.name} sign-in</h2>
          <p className="muted">
            Lets the agent run private actions, the ones only signed-in people have. You sign in on {state.product.name}’s own page, and your password is never seen or stored.
          </p>
          <SignIn state={state} onChange={() => mutate()} />
        </section>
      </div>

      <footer className="connect-end">
        <button className="button button-primary button-large" onClick={start} disabled={!vault.llm.saved || running} aria-busy={starting}>
          {running ? "Discovery is running" : vault.session.saved ? "Start discovery" : "Start with public actions"}
          <ArrowRight aria-hidden />
        </button>
        <p className="muted" role="status">
          {!vault.llm.saved
            ? "Save a language model key to continue."
            : vault.session.saved
              ? `Looks around ${state.product.name} with test items only. It never sends, deletes or buys anything.`
              : "You can sign in later to add private actions."}
        </p>
        {startError && <p className="error" role="alert">{startError}</p>}
      </footer>
      <StartOver state={state} />
    </div>
  );
}
