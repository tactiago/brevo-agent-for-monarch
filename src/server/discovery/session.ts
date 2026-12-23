import { chromium, type Browser, type BrowserContext } from "playwright";
import type { ProductSession } from "../agent/executor.ts";
import type { ProductProfile } from "../products/types.ts";
import { saveSecret } from "../vault/vault.ts";

export class BrowserError extends Error {
  override name = "BrowserError";
}

export async function launchBrowser(headless: boolean): Promise<Browser> {
  try {
    return await chromium.launch({ channel: "chrome", headless });
  } catch {
    try {
      return await chromium.launch({ headless });
    } catch {
      throw new BrowserError(
        "We couldn't open a browser. Install Google Chrome, or run: pnpm exec playwright install chromium",
      );
    }
  }
}

const SIGN_IN_PATH = /log-?in|sign-?(in|up)|auth|register|verify|2fa|mfa|otp/i;

/**
 * Opens a window for the person to sign in by themselves. We only look at the
 * result: the password is typed into the product's own page and never recorded.
 */
export async function connectSession(
  product: ProductProfile,
  options: { signal?: AbortSignal; timeoutMs?: number; browser?: Browser } = {},
): Promise<{ cookies: number }> {
  const browser = options.browser ?? (await launchBrowser(false));
  try {
    const context = await browser.newContext({ viewport: null });
    const headers: ProductSession["headers"] = {};
    let confirmed = false;
    const appHost = new URL(product.appUrl).hostname;
    context.on("requestfinished", (request) => {
      void (async () => {
        const host = new URL(request.url()).hostname;
        if (!["xhr", "fetch"].includes(request.resourceType())) return;
        if (!product.hosts.test(host) || product.ignoredHosts.test(host)) return;
        const page = new URL(request.frame().url());
        if (page.hostname !== appHost || SIGN_IN_PATH.test(page.pathname)) return;
        const response = await request.response();
        if (!response?.ok() || !(response.headers()["content-type"] ?? "").includes("json")) return;
        headers[host] = { ...headers[host], ...customHeaders(await request.allHeaders()) };
        confirmed = true;
      })().catch(() => undefined);
    });
    const page = await context.newPage();
    await page.goto(product.appUrl, { waitUntil: "domcontentloaded" });
    const deadline = Date.now() + (options.timeoutMs ?? 10 * 60_000);
    while (!confirmed) {
      if (options.signal?.aborted) throw new BrowserError("Sign-in was canceled.");
      if (!browser.isConnected() || !context.pages().length) throw new BrowserError("The sign-in window was closed before you signed in.");
      if (Date.now() > deadline) throw new BrowserError("Sign-in took too long. Try again.");
      await new Promise((done) => setTimeout(done, 500));
    }
    // Lets the app finish loading so late tokens and headers are included.
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    return await saveSession(context, product, headers);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

const STANDARD_HEADER = /^(:.*|accept.*|cookie|host|origin|referer|user-agent|content-.*|connection|pragma|cache-control|sec-.*|if-.*|priority|dnt)$/i;

const customHeaders = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !STANDARD_HEADER.test(name)));

export async function saveSession(
  context: BrowserContext,
  product: ProductProfile,
  headers: ProductSession["headers"],
): Promise<{ cookies: number }> {
  const state = await context.storageState();
  const session: ProductSession = {
    cookies: state.cookies
      .filter((c) => product.hosts.test(c.domain.replace(/^\./, "")))
      .map(({ name, value, domain, path, expires, secure }) => ({ name, value, domain, path, expires, secure })),
    origins: state.origins.filter((o) => product.hosts.test(new URL(o.origin).hostname)),
    headers,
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
