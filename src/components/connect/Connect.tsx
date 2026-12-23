"use client";

import { ArrowRight, Check, ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { api, useAppState, useThreadList } from "@/lib/api.ts";
import type { AuthMethod } from "@/server/products/auth-methods.ts";

const PROVIDER: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };

function guess(key: string): string | null {
  if (/^sk-ant-/.test(key)) return "Anthropic";
  if (/^(AIza|AQ\.)/.test(key)) return "Google";
  if (/^sk-/.test(key) && key.length > 6) return "OpenAI";
  return null;
}

export function Connect() {
  const router = useRouter();
  const { data: state, error, mutate } = useAppState(2000);
  const threads = useThreadList();
  const [product, setProduct] = useState<{ name: string; methods: AuthMethod[] } | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  if (error) return <div className="page page-narrow"><p className="error" role="alert">{(error as Error).message}</p></div>;
  if (!state) return <div className="page page-narrow" aria-busy="true"><p className="muted">Loading…</p></div>;
  const { vault } = state;
  const running = state.latestRun?.status === "running";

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

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <h1>{vault.llm.saved ? "Vault" : "Connect your account"}</h1>
        <p className="muted">
          Keys and your sign-in are encrypted on this computer. Saved values are never shown again, not even to the agent.
        </p>
      </header>

      <div className="connect">
        <section aria-labelledby="llm">
          <h2 id="llm">Language model</h2>
          <p className="muted">Runs the chat and the discovery. Use a key from Anthropic, OpenAI or Google.</p>
          <KeyLimits />
          <SecretField
            id="llm"
            label="LLM API key"
            saved={vault.llm.saved}
            savedText={`${PROVIDER[String(vault.llm.meta.provider)] ?? "LLM"} key saved`}
            describe={(value) => (guess(value) ? `Looks like ${guess(value) === "Google" ? "a" : "an"} ${guess(value)} key.` : null)}
            onDone={() => mutate()}
          />
          {vault.llm.saved && <ModelPicker model={state.model} models={JSON.parse(String(vault.llm.meta.models ?? "[]"))} onDone={() => mutate()} />}
        </section>

        <section aria-labelledby="product">
          <h2 id="product">Product</h2>
          <p className="muted">The agent finds out how people sign in there.</p>
          <ProductField onFound={(found) => { setProduct(found); void mutate(); }} />
          {product && (
            <div className="found" role="status">
              <p>{product.methods.length ? `${product.name} accepts:` : `We found no sign-in options on ${product.name}. You can still try signing in below.`}</p>
              <ul>
                {product.methods.map((m) => (
                  <li key={m.id}><Check aria-hidden /><span>{m.label}</span><small>{m.unlocks === "public" ? "public actions" : "private actions"}</small></li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {state.product.apiKey && (
          <section aria-labelledby="key">
            <h2 id="key">{state.product.name} API key</h2>
            <p className="muted">
              Lets the agent run public actions. Create a key under API keys, not SMTP, and choose the shortest expiry, 7 days.{" "}
              <a href={state.product.apiKey.helpUrl} target="_blank" rel="noreferrer">Open {state.product.name} API keys<ExternalLink aria-hidden /></a>
            </p>
            <SecretField id="api-key" label={state.product.apiKey.label} saved={vault.apiKey.saved} savedText={vault.apiKey.meta.account ? `Key saved for ${vault.apiKey.meta.account}` : "Key saved"} onDone={() => mutate()} />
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
    </div>
  );
}

/** The key stays on this computer, so its own limits are the second lock. */
function KeyLimits() {
  return (
    <details className="limits">
      <summary>Protect it with a spend limit and an expiry date</summary>
      <p className="muted">Create a key only for this app and delete it when you finish. If it ever leaks, the limits cap the damage.</p>
      <ul>
        <li><a href="https://platform.claude.com/docs/en/manage-claude/api-keys" target="_blank" rel="noreferrer">Anthropic<ExternalLink aria-hidden /></a> Expiry from 3 hours, on the key. Spend limit on a workspace you create for it.</li>
        <li><a href="https://developers.openai.com/api/docs/guides/spend-limits" target="_blank" rel="noreferrer">OpenAI<ExternalLink aria-hidden /></a> Expiry date and monthly hard limit, both on the key.</li>
        <li><a href="https://aistudio.google.com/docs/billing" target="_blank" rel="noreferrer">Google<ExternalLink aria-hidden /></a> Monthly spend cap on the project. Keys don’t expire, so delete it afterwards.</li>
      </ul>
    </details>
  );
}

function SecretField(props: {
  id: "llm" | "api-key";
  label: string;
  saved: boolean;
  savedText: string;
  describe?: (value: string) => string | null;
  onDone: () => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/vault/${props.id}`, { method: "PUT", body: { value: input.current?.value ?? "" } });
      if (input.current) input.current.value = "";
      await props.onDone();
      setEditing(false);
      setNote(null);
    } catch (cause) {
      setError((cause as Error).message);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  if (props.saved && !editing) {
    return (
      <div className="saved">
        <span className="saved-text"><Check aria-hidden />{props.savedText}</span>
        <button className="button button-small button-quiet" onClick={() => setEditing(true)}>Replace</button>
      </div>
    );
  }
  return (
    <form onSubmit={save} noValidate>
      <div className="inline-form">
        <input
          ref={input}
          className="field"
          type="password"
          name={props.id}
          aria-label={props.label}
          aria-invalid={!!error}
          aria-describedby={`${props.id}-help`}
          placeholder={`Paste your ${props.label}…`}
          autoComplete="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          onChange={(event) => { setError(null); setNote(props.describe?.(event.target.value.trim()) ?? null); }}
        />
        <button className="button button-secondary" aria-busy={busy}>Check & save</button>
        {props.saved && <button type="button" className="button button-quiet" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>}
      </div>
      <p id={`${props.id}-help`} className={error ? "error" : "help"} role={error ? "alert" : undefined}>{error ?? note ?? "\u00a0"}</p>
    </form>
  );
}

function ModelPicker({ model, models, onDone }: { model: string | null; models: string[]; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <label className="model">
      <span className="muted">Model</span>
      <select
        className="field"
        value={model ?? ""}
        onChange={async (event) => {
          setError(null);
          try {
            await api("/settings", { method: "PATCH", body: { model: event.target.value } });
            onDone();
          } catch (cause) {
            setError((cause as Error).message);
          }
        }}
      >
        {models.map((name) => <option key={name}>{name}</option>)}
      </select>
      {error && <span className="error" role="alert">{error}</span>}
    </label>
  );
}

function ProductField({ onFound }: { onFound: (found: { name: string; methods: AuthMethod[] }) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const url = String(new FormData(event.currentTarget).get("url"));
        setBusy(true);
        setError(null);
        try {
          const found = await api<{ product: { name: string }; methods: AuthMethod[] }>("/product", { method: "POST", body: { url } });
          onFound({ name: found.product.name, methods: found.methods });
        } catch (cause) {
          setError((cause as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="inline-form">
        <input className="field" type="url" inputMode="url" name="url" aria-label="Product web address" aria-invalid={!!error} aria-describedby="url-help" defaultValue="brevo.com" autoComplete="off" spellCheck={false} />
        <button className="button button-secondary" aria-busy={busy}>Find sign-in options</button>
      </div>
      <p id="url-help" className={error ? "error" : "help"} role={error ? "alert" : undefined}>{error ?? (busy ? "Opening the sign-in page. This takes about 10 seconds." : "\u00a0")}</p>
    </form>
  );
}

function SignIn({ state, onChange }: { state: NonNullable<ReturnType<typeof useAppState>["data"]>; onChange: () => void }) {
  const { signIn, product, vault } = state;
  const waiting = signIn.status === "waiting";
  const open = async () => { await api("/session", { method: "POST" }).catch(() => undefined); onChange(); };

  if (signIn.status === "checking") {
    return (
      <div className="saved" role="status">
        <span className="saved-text"><span className="pulse" aria-hidden />Checking your sign-in…</span>
      </div>
    );
  }
  if (waiting) {
    return (
      <>
      <div className="saved" role="status">
        <span className="saved-text"><span className="pulse" aria-hidden />Use the window that opened. When you see your {product.name} home page, leave it open and come back here.</span>
        <button className="button button-small button-secondary" onClick={async () => { await api("/session", { method: "PATCH" }).catch(() => undefined); onChange(); }}>I’m signed in</button>
        <button className="button button-small button-quiet" onClick={async () => { await api("/session", { method: "DELETE" }); onChange(); }}>Cancel</button>
      </div>
      {signIn.error && <p className="error" role="alert">{signIn.error}</p>}
      </>
    );
  }
  if (vault.session.saved) {
    return (
      <div className="saved">
        <span className="saved-text"><Check aria-hidden />Signed in to {product.name}</span>
        <button className="button button-small button-quiet" onClick={open}>Sign in again</button>
        <button className="button button-small button-quiet" onClick={async () => { await api("/vault/session", { method: "DELETE" }); onChange(); }}>Forget</button>
      </div>
    );
  }
  return (
    <>
      <button className="button button-secondary" onClick={open}>Sign in to {product.name}<ExternalLink aria-hidden /></button>
      <p className={signIn.status === "failed" ? "error" : "help"} role={signIn.status === "failed" ? "alert" : undefined}>
        {signIn.status === "failed" ? signIn.error : "Opens a separate Chrome window. Sign in the way you usually do."}
      </p>
    </>
  );
}
