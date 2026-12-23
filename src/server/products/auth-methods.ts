import { launchBrowser } from "../discovery/session.ts";
import type { ProductProfile } from "./types.ts";

export type AuthMethod = {
  id: "password" | "google" | "apple" | "microsoft" | "sso" | "api_key";
  label: string;
  unlocks: "public" | "private";
};

const SIGN_IN: [AuthMethod["id"], string, RegExp][] = [
  ["google", "Google account", /\bgoogle\b/i],
  ["apple", "Apple account", /\bapple\b/i],
  ["microsoft", "Microsoft account", /\bmicrosoft\b|office 365/i],
  ["sso", "Company single sign-on", /\bsso\b|\bsaml\b|single sign/i],
];

/** Reads the real sign-in page, so it also works for products we don't know. */
export async function detectAuthMethods(product: ProductProfile): Promise<AuthMethod[]> {
  const methods: AuthMethod[] = [];
  if (product.apiKey) methods.push({ id: "api_key", label: product.apiKey.label, unlocks: "public" });
  const browser = await launchBrowser(true);
  try {
    const page = await browser.newPage();
    await page.goto(product.loginUrl, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
    if (!(await page.locator("input[type=password]").count())) {
      const link = page.getByRole("link", { name: /^(log ?in|sign ?in)$/i }).first();
      if (await link.count()) {
        const href = await link.evaluate((a) => (a as unknown as { href: string }).href);
        if (/^https:/.test(href)) await page.goto(href, { timeout: 20_000 });
        await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
      }
    }
    if (await page.locator("input[type=password], input[type=email]").count()) {
      methods.push({ id: "password", label: "Email and password", unlocks: "private" });
    }
    const controls = await page
      .locator("button, a, [role=button], iframe")
      .evaluateAll((nodes) =>
        nodes.map((n) => `${n.textContent ?? ""} ${n.getAttribute("aria-label") ?? ""} ${n.getAttribute("title") ?? ""}`),
      );
    for (const [id, label, pattern] of SIGN_IN) {
      // Short labels only: long texts mention these names for other reasons.
      if (controls.some((text) => text.trim().length < 80 && pattern.test(text) && !/play|store|download/i.test(text))) {
        methods.push({ id, label, unlocks: "private" });
      }
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  return methods;
}
