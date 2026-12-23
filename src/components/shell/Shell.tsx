"use client";

import { BookOpen, Gauge, KeyRound, Menu, MessageSquare, MoreHorizontal, Pencil, Radar, SquarePen, Trash2, Workflow, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, useAppState, useThreadList, type ThreadSummary } from "@/lib/api.ts";

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="topbar">
        <button className="icon-button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen(!open)}>
          {open ? <X aria-hidden /> : <Menu aria-hidden />}
        </button>
        <span className="brand" translate="no">Brevo Agent</span>
      </header>
      <Sidebar open={open} />
      {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
      <main id="main" className="main" tabIndex={-1}>{children}</main>
    </div>
  );
}

function Sidebar({ open }: { open: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const { data: state } = useAppState();
  const { data } = useThreadList();
  const [busy, setBusy] = useState(false);
  const locked = state && !state.vault.llm.saved;

  async function newChat() {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/threads", { method: "POST" });
      router.push(`/chat/${id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside id="sidebar" className="sidebar" data-open={open}>
      <span className="brand" translate="no">Brevo Agent</span>
      <button className="button button-secondary new-chat" onClick={newChat} disabled={busy || locked}>
        <SquarePen aria-hidden />New chat
      </button>
      <nav className="threads" aria-label="Chats">
        {data?.threads.map((thread) => (
          <ThreadRow key={thread.id} thread={thread} active={path === `/chat/${thread.id}`} />
        ))}
        {data && !data.threads.length && <p className="hint">Your chats will show up here.</p>}
      </nav>
      <Link className="sidebar-link" href="/catalog" aria-current={path === "/catalog" ? "page" : undefined}>
        <BookOpen aria-hidden />
        <span>
          <b>Catalog</b>
          <small>
            {state ? `Chats use these ${state.catalog.total.toLocaleString("en")} actions` : "Chats use these actions"}
          </small>
        </span>
      </Link>
      <Link className="sidebar-link" href="/connect" aria-current={path === "/connect" ? "page" : undefined}>
        <KeyRound aria-hidden />
        <span>
          <b>Vault</b>
          <small>Your keys and sign-in</small>
        </span>
      </Link>
      <Link className="sidebar-link" href="/usage" aria-current={path === "/usage" ? "page" : undefined}>
        <Gauge aria-hidden />
        <span>
          <b>Usage</b>
          <small>Tokens and traces</small>
        </span>
      </Link>
      <Link className="sidebar-link" href="/architecture" aria-current={path === "/architecture" ? "page" : undefined}>
        <Workflow aria-hidden />
        <span>
          <b>Architecture</b>
          <small>How the agent works</small>
        </span>
      </Link>
    </aside>
  );
}

function ThreadRow({ thread, active }: { thread: ThreadSummary; active: boolean }) {
  const { mutate } = useThreadList();
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "menu" | "rename" | "delete">("view");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode === "view") return;
    const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setMode("view");
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setMode("view");
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", escape);
    };
  }, [mode]);

  if (mode === "rename") {
    return (
      <div ref={box}>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const title = String(new FormData(event.currentTarget).get("title")).trim();
            setMode("view");
            if (title && title !== thread.title) {
              await api(`/threads/${thread.id}`, { method: "PATCH", body: { title } });
              await mutate();
            }
          }}
        >
          <input className="field field-small" name="title" aria-label="Chat name" defaultValue={thread.title} maxLength={120} autoFocus autoComplete="off" onFocus={(e) => e.target.select()} />
        </form>
      </div>
    );
  }
  return (
    <div className="thread" ref={box} data-active={active}>
      <Link className="row" href={`/chat/${thread.id}`} aria-current={active ? "page" : undefined} title={thread.title}>
        {thread.kind === "discovery" ? <Radar aria-hidden /> : <MessageSquare aria-hidden />}
        <span className="truncate">{thread.title}</span>
      </Link>
      <button className="icon-button thread-menu" aria-label={`Options for ${thread.title}`} aria-expanded={mode !== "view"} onClick={() => setMode(mode === "view" ? "menu" : "view")}>
        <MoreHorizontal aria-hidden />
      </button>
      {mode === "menu" && (
        <div className="popover">
          <button className="row" onClick={() => setMode("rename")} autoFocus><Pencil aria-hidden />Rename</button>
          <button className="row" onClick={() => setMode("delete")}><Trash2 aria-hidden />Delete</button>
        </div>
      )}
      {mode === "delete" && (
        <div className="popover" role="alertdialog" aria-label="Delete this chat?">
          <p>Delete this chat? What was done in the product stays as it is.</p>
          <div className="actions">
            <button className="button button-small button-quiet" onClick={() => setMode("view")} autoFocus>Keep</button>
            <button
              className="button button-small button-danger"
              onClick={async () => {
                await api(`/threads/${thread.id}`, { method: "DELETE" });
                await mutate();
                if (active) router.push("/");
              }}
            >
              Delete chat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
