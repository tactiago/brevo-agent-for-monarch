import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import type { ProductSession } from "../agent/executor.ts";
import { dataDir } from "../db.ts";
import type { ProductProfile } from "../products/types.ts";
import { saveSecret } from "../vault/vault.ts";

export class BrowserError extends Error {
  override name = "BrowserError";
}

const NO_BROWSER = "We couldn't open a browser. Install Google Chrome, or run: pnpm exec playwright install chromium";

export async function launchBrowser(headless: boolean): Promise<Browser> {
  try {
    return await chromium.launch({ channel: "chrome", headless });
  } catch {
    try {
      return await chromium.launch({ headless });
    } catch {
      throw new BrowserError(NO_BROWSER);
    }
  }
}

/** Google Chrome when it is installed, otherwise Playwright's own Chromium. */
function browserPath(): string {
  const programs = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA];
  const found = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/opt/google/chrome/chrome",
    ...programs.flatMap((dir) => (dir ? [join(dir, "Google/Chrome/Application/chrome.exe")] : [])),
    chromium.executablePath(),
  ].find((path) => existsSync(path));
  if (!found) throw new BrowserError(NO_BROWSER);
  return found;
}

const SIGN_IN_PATH = /log-?in|sign-?(in|up)|auth|register|verify|2fa|mfa|otp/i;
const aborted = (signal: AbortSignal) =>
  new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true })));

/** With port 0 Chrome would call itself automated even before anything connects. */
const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = createServer().once("error", fail).listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

/**
 * Opens an ordinary Chrome window for the person to sign in by themselves. We
 * connect to it only after they say they are done, because Google and others
 * refuse sign-in while software drives the browser. The session is read from that
 * same window: Brevo ends a session that is reopened in another browser.
 */
export async function connectSession(
  product: ProductProfile,
  options: {
    /** Resolves the next time the person says they are signed in. */
    done: () => Promise<void>;
    canceled: AbortSignal;
    onStatus?: (status: "waiting" | "checking", note: string | null) => void;
  },
): Promise<{ cookies: number }> {
  const executable = browserPath();
  // A fixed place, so a profile left behind by a crash is removed the next time.
  const profile = join(dataDir(), "sign-in-profile");
  const clean = () => rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await clean();
  const port = await freePort();
  const child = spawn(
    executable,
    [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--no-first-run", "--no-default-browser-check", "--new-window", product.appUrl],
    { stdio: "ignore" },
  );
  const stop = () => child.kill();
  process.once("exit", stop);
  let gone = false;
  const exited = new Promise<void>((done) => {
    child.once("exit", () => { gone = true; done(); });
    child.once("error", () => { gone = true; done(); });
  });
  try {
    for (;;) {
      await Promise.race([options.done(), exited, aborted(options.canceled)]);
      if (options.canceled.aborted) throw new BrowserError("Sign-in was canceled.");
      if (gone) throw new BrowserError("The sign-in window was closed. Keep it open until the app confirms your sign-in.");
      options.onStatus?.("checking", null);
      const reading = readSession(port, product);
      reading.catch(() => undefined);
      const result = await Promise.race([reading, aborted(options.canceled)]);
      if (options.canceled.aborted) throw new BrowserError("Sign-in was canceled.");
      if (result) return result;
      options.onStatus?.("waiting", `${product.name} is still asking you to sign in. Finish in the window that opened, then try again.`);
    }
  } finally {
    stop();
    const force = setTimeout(() => child.kill("SIGKILL"), 8000);
    await exited;
    clearTimeout(force);
    process.off("exit", stop);
    await clean();
  }
}

/** Looks at the window the person just used. Returns null when it is not signed in. */
async function readSession(port: number, product: ProductProfile): Promise<{ cookies: number } | null> {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  try {
    const context = browser.contexts()[0]!;
    const headers: ProductSession["headers"] = {};
    const statuses: Record<string, number> = {};
    let identity: Record<string, string> = {};
    let answered = false;
    const inside = (address: string) => {
      const url = new URL(address);
      return product.hosts.test(url.hostname) && !product.ignoredHosts.test(url.hostname) && !SIGN_IN_PATH.test(url.pathname);
    };
    const page = context.pages().find((p) => inside(p.url()));
    if (!page) {
      report(context.pages().map((p) => p.url()), statuses);
      return null;
    }
    context.on("requestfinished", (request) => {
      void (async () => {
        const host = new URL(request.url()).hostname;
        if (!["xhr", "fetch"].includes(request.resourceType())) return;
        if (!product.hosts.test(host) || product.ignoredHosts.test(host)) return;
        const response = await request.response();
        if (!response) return;
        const key = `${host} ${response.status()} ${response.headers()["cf-mitigated"] ?? ""}`.trim();
        statuses[key] = (statuses[key] ?? 0) + 1;
        if (!inside(request.frame().url())) return;
        if (!response.ok() || !(response.headers()["content-type"] ?? "").includes("json")) return;
        const sent = await request.allHeaders();
        headers[host] = { ...headers[host], ...customHeaders(sent) };
        identity = Object.fromEntries(Object.entries(sent).filter(([name]) => IDENTITY_HEADER.test(name)));
        answered = true;
      })().catch(() => undefined);
    });
    // Loads the same tab again to see the headers the product's own page sends.
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    // Signed out, a product soon moves to its sign-in page or shows a password
    // field. Staying inside for a while means the session works.
    let insideFor = 0;
    for (let step = 0; step < 60 && insideFor < (answered ? 6 : 20); step++) {
      await new Promise((done) => setTimeout(done, 500));
      const stays = inside(page.url()) && !(await page.locator("input[type=password]").count().catch(() => 1));
      insideFor = stays ? insideFor + 1 : 0;
      if (!stays && step >= 16) break;
    }
    if (insideFor < 6) {
      report([page.url()], statuses);
      return null;
    }
    // Lets the app finish loading so late tokens and headers are included.
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    identity["user-agent"] ??= await page.evaluate(() => navigator.userAgent);
    return await saveSession(context, product, headers, identity);
  } finally {
    // Only disconnects: the window stays open for the person.
    await browser.close().catch(() => undefined);
  }
}

/** Addresses without their query and counts only: never a cookie or a token. */
function report(urls: string[], statuses: Record<string, number>): void {
  const pages = urls.map((address) => { const url = new URL(address); return url.hostname + url.pathname; });
  console.warn("[sign-in] not confirmed", JSON.stringify({ pages, statuses }));
}

/** What tells one browser from another. The session only works with the same values. */
const IDENTITY_HEADER = /^(user-agent|accept-language|sec-ch-ua(-mobile|-platform)?)$/i;
const STANDARD_HEADER = /^(:.*|accept.*|cookie|host|origin|referer|user-agent|content-.*|connection|pragma|cache-control|sec-.*|if-.*|priority|dnt)$/i;

const customHeaders = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !STANDARD_HEADER.test(name)));

export async function saveSession(
  context: BrowserContext,
  product: ProductProfile,
  headers: ProductSession["headers"],
  browser: ProductSession["browser"],
): Promise<{ cookies: number }> {
  const state = await context.storageState();
  const session: ProductSession = {
    cookies: state.cookies
      .filter((c) => product.hosts.test(c.domain.replace(/^\./, "")))
      .map(({ name, value, domain, path, expires, secure }) => ({ name, value, domain, path, expires, secure })),
    origins: state.origins.filter((o) => product.hosts.test(new URL(o.origin).hostname)),
    headers,
    browser,
  };
  saveSecret("product_session", JSON.stringify(session), { cookies: session.cookies.length });
  return { cookies: session.cookies.length };
}

/** A fresh browser that starts already signed in. */
export async function openSignedIn(browser: Browser, session: ProductSession): Promise<BrowserContext> {
  return browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 900 },
    storageState: {
      cookies: session.cookies.map((c) => ({ ...c, httpOnly: false, sameSite: "Lax" as const })),
      origins: session.origins,
    },
  });
}
