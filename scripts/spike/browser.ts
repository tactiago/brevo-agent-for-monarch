/**
 * Spike: opens a real browser window for a manual sign-in and records the
 * product's own JSON traffic. Raw records stay in `.data/spike` (gitignored,
 * owner-only). The console only prints redacted lines.
 */
import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { chromium, type Request } from "playwright";
import { redactUrl } from "../../src/server/discovery/capture/redact.ts";

const START_URL = process.argv[2] ?? "https://app.brevo.com/";
const DIR = ".data/spike";
mkdirSync(DIR, { recursive: true, mode: 0o700 });
const RAW = `${DIR}/traffic.jsonl`;
appendFileSync(RAW, "");
chmodSync(RAW, 0o600);

const context = await chromium.launchPersistentContext(`${DIR}/profile`, {
  channel: "chrome",
  headless: false,
  viewport: null,
  args: ["--remote-debugging-port=9333", "--remote-debugging-address=127.0.0.1"],
});

let count = 0;
async function record(request: Request) {
  if (!["xhr", "fetch"].includes(request.resourceType())) return;
  const host = new URL(request.url()).hostname;
  if (!/(^|\.)(brevo|sendinblue)\.com$/.test(host)) return;
  // The sign-in exchange carries the password: never record it.
  if (/^(login|auth|account|accounts)\./.test(host)) return;
  if (/passw(or)?d|"otp"/i.test(request.postData() ?? "")) return;
  const response = await request.response();
  if (!response) return;
  const type = response.headers()["content-type"] ?? "";
  if (!type.includes("json") && request.method() === "GET") return;
  const entry = {
    id: ++count,
    at: new Date().toISOString(),
    page: request.frame().url(),
    method: request.method(),
    url: request.url(),
    requestHeaders: await request.allHeaders(),
    requestBody: request.postData(),
    status: response.status(),
    responseType: type,
    responseBody: await response.text().catch(() => null),
  };
  appendFileSync(RAW, `${JSON.stringify(entry)}\n`);
  console.log(`#${entry.id} ${entry.method} ${entry.status} ${redactUrl(entry.url)}`);
}

context.on("requestfinished", (request) => {
  record(request).catch(() => undefined);
});

const page = context.pages()[0] ?? (await context.newPage());
await page.goto(START_URL);
console.log("READY: sign in to Brevo in the window that just opened.");
await new Promise<void>((resolve) => context.on("close", () => resolve()));
console.log("CLOSED");
