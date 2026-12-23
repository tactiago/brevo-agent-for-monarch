"use client";

/** The fields themselves, shared by the setup steps and Vault. */
import { Check, ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, useThreadList, type AppState } from "@/lib/api.ts";
import type { AuthMethod } from "@/server/products/auth-methods.ts";

const PROVIDER: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };

/** Whole keys only, so a half-typed one is never sent. Other formats can still be saved with the button. */
const COMPLETE_LLM_KEY = /^(sk-ant-(?!admin)[\w-]{32,}|sk-(?!ant-|or-)[\w-]{40,}|AIza[\w-]{35}|AQ\.[\w.-]{32,})$/;
const AUTO_SAVE_DELAY = 400;

function guess(key: string): string | null {
  if (/^sk-ant-/.test(key)) return "Anthropic";
  if (/^(AIza|AQ\.)/.test(key)) return "Google";
  if (/^sk-/.test(key) && key.length > 6) return "OpenAI";
  return null;
}

/** The key stays on this computer, so its own limits are the second lock. */
export function KeyLimits({ title = "Protect it with a spend limit and an expiry date" }: { title?: string }) {
  return (
    <details className="limits">
      <summary>{title}</summary>
      <p className="muted">Create a key only for this app and delete it when you finish. If it ever leaks, the limits cap the damage.</p>
      <ul>
        <li><a href="https://platform.claude.com/docs/en/manage-claude/api-keys" target="_blank" rel="noreferrer">Anthropic<ExternalLink aria-hidden /></a> Expiry from 3 hours, on the key. Spend limit on a workspace you create for it.</li>
        <li><a href="https://developers.openai.com/api/docs/guides/spend-limits" target="_blank" rel="noreferrer">OpenAI<ExternalLink aria-hidden /></a> Expiry date and monthly hard limit, both on the key.</li>
        <li><a href="https://aistudio.google.com/docs/billing" target="_blank" rel="noreferrer">Google<ExternalLink aria-hidden /></a> Monthly spend cap on the project. Keys don’t expire, so delete it afterwards.</li>
      </ul>
    </details>
  );
}

type FieldProps = { state: AppState; onDone: () => Promise<unknown>; primary?: boolean };

export function LlmKeyField({ state, ...rest }: FieldProps) {
  const { saved, meta } = state.vault.llm;
  return (
    <SecretField
      id="llm"
      label="LLM API key"
      complete={COMPLETE_LLM_KEY}
      saved={saved}
      savedText={`${PROVIDER[String(meta.provider)] ?? "LLM"} key saved`}
      describe={(value) => (guess(value) ? `Looks like ${guess(value) === "Google" ? "a" : "an"} ${guess(value)} key.` : null)}
      {...rest}
    />
  );
}

export function ApiKeyField({ state, ...rest }: FieldProps) {
  const { apiKey } = state.product;
  const { saved, meta } = state.vault.apiKey;
  if (!apiKey) return null;
  return <SecretField id="api-key" label={apiKey.label} complete={new RegExp(apiKey.completePattern)} saved={saved} savedText={meta.account ? `Key saved for ${meta.account}` : "Key saved"} {...rest} />;
}

export function useStartDiscovery() {
  const router = useRouter();
  const threads = useThreadList();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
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
  return { start, starting, startError };
}

function SecretField(props: {
  id: "llm" | "api-key";
  label: string;
  complete: RegExp;
  saved: boolean;
  savedText: string;
  describe?: (value: string) => string | null;
  onDone: () => Promise<unknown>;
  /** The one next action on the screen, as in the setup steps. */
  primary?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function save(event?: FormEvent) {
    event?.preventDefault();
    clearTimeout(timer.current);
    if (busy) return;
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
          readOnly={busy}
          onChange={(event) => {
            const value = event.target.value.trim();
            setError(null);
            setNote(props.describe?.(value) ?? null);
            clearTimeout(timer.current);
            if (props.complete.test(value)) timer.current = setTimeout(() => void save(), AUTO_SAVE_DELAY);
          }}
        />
        <button className={`button ${props.primary ? "button-primary" : "button-secondary"}`} aria-busy={busy}>Check & save</button>
        {props.saved && <button type="button" className="button button-quiet" onClick={() => { clearTimeout(timer.current); setEditing(false); setError(null); }}>Cancel</button>}
      </div>
      <p id={`${props.id}-help`} className={error ? "error" : "help"} role={error ? "alert" : "status"}>{error ?? (busy ? "Checking and saving…" : null) ?? note ?? "\u00a0"}</p>
    </form>
  );
}

export function ModelPicker({ model, models, onDone }: { model: string | null; models: string[]; onDone: () => void }) {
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

export type Found = { name: string; methods: AuthMethod[] };

export function ProductField(props: { address: string; onFound: (found: Found) => void; onEdit?: () => void; primary?: boolean; children?: ReactNode }) {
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
          props.onFound({ name: found.product.name, methods: found.methods });
        } catch (cause) {
          setError((cause as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="inline-form">
        <input className="field" type="url" inputMode="url" name="url" aria-label="Product web address" aria-invalid={!!error} aria-describedby="url-help" defaultValue={props.address} autoComplete="off" spellCheck={false} readOnly={busy} onChange={() => { setError(null); props.onEdit?.(); }} />
        {(!busy && props.children) || <button className={`button ${props.primary ? "button-primary" : "button-secondary"}`} aria-busy={busy}>Find sign-in options</button>}
      </div>
      <p id="url-help" className={error ? "error" : "help"} role={error ? "alert" : "status"}>{error ?? (busy ? "Opening the sign-in page. This takes about 10 seconds." : "\u00a0")}</p>
    </form>
  );
}

export function FoundMethods({ product }: { product: Found }) {
  return (
    <div className="found" role="status">
      <p>{product.methods.length ? `${product.name} accepts:` : `We found no sign-in options on ${product.name}. You can still try to sign in later.`}</p>
      <ul>
        {product.methods.map((m) => (
          <li key={m.id}><Check aria-hidden /><span>{m.label}</span><small>{m.unlocks === "public" ? "public actions" : "private actions"}</small></li>
        ))}
      </ul>
    </div>
  );
}

export function SignIn({ state, onChange, primary }: { state: AppState; onChange: () => void; primary?: boolean }) {
  const main = primary ? "button-primary" : "button-secondary";
  const { signIn, product, vault } = state;
  const waiting = signIn.status === "waiting";
  const open = async () => { await api("/session", { method: "POST" }).catch(() => undefined); onChange(); };

  // In the setup the message and the two choices stack like every other step.
  if (primary && (waiting || signIn.status === "checking")) {
    return (
      <>
        <p className="saved note" role="status">
          <span className="pulse" aria-hidden />
          {waiting ? `Use the window that opened. When you see your ${product.name} home page, leave it open and come back here.` : "Checking your sign-in. Keep the window open."}
        </p>
        {waiting && signIn.error && <p className="error" role="alert">{signIn.error}</p>}
        <button className="button button-primary" aria-busy={!waiting} onClick={async () => { await api("/session", { method: "PATCH" }).catch(() => undefined); onChange(); }}>I’m signed in</button>
        <button className="button button-secondary" onClick={async () => { await api("/session", { method: "DELETE" }).catch(() => undefined); onChange(); }}>Cancel</button>
      </>
    );
  }
  if (waiting) {
    return (
      <>
        <div className="saved" role="status">
          <span className="saved-text"><span className="pulse" aria-hidden />Use the window that opened. When you see your {product.name} home page, leave it open and come back here.</span>
          <button className={`button button-small ${main}`} onClick={async () => { await api("/session", { method: "PATCH" }).catch(() => undefined); onChange(); }}>I’m signed in</button>
          <button className="button button-small button-quiet" onClick={async () => { await api("/session", { method: "DELETE" }); onChange(); }}>Cancel</button>
        </div>
        {signIn.error && <p className="error" role="alert">{signIn.error}</p>}
      </>
    );
  }
  if (signIn.status === "checking") {
    return (
      <div className="saved" role="status">
        <span className="saved-text"><span className="pulse" aria-hidden />Checking your sign-in…</span>
      </div>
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
      <button className={`button ${main}`} onClick={open}>Sign in to {product.name}<ExternalLink aria-hidden /></button>
      <p className={signIn.status === "failed" ? "error" : "help"} role={signIn.status === "failed" ? "alert" : undefined}>
        {signIn.status === "failed" ? signIn.error : "Opens a separate Chrome window. Sign in the way you usually do."}
      </p>
    </>
  );
}
