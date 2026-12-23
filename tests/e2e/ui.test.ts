/** The built app in a real browser, with a local stand-in for the model. */
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startApp } from "./app.ts";
import { startFakeAnthropic } from "./fake-anthropic.ts";

const KEY = `sk-ant-e2e-secret-value-${"x".repeat(40)}`;
const DELETE = "contacts.delete_list";
let fake: Awaited<ReturnType<typeof startFakeAnthropic>>;
let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  fake = await startFakeAnthropic(({ lastUser, toolResults }) => {
    if (lastUser.includes("reject")) return { status: 401 };
    if (lastUser.includes("limit")) return { status: 400, error: "You have reached your specified workspace API usage limits." };
    if (lastUser.includes("wait")) return { delayMs: 20_000, text: "Too late." };
    if (lastUser.toLowerCase().includes("chart")) {
      if (toolResults === 0) {
        return {
          tool: {
            name: "generateSandboxedUi",
            input: {
              initialHeight: 160,
              placeholderMessages: ["Drawing the chart"],
              css: "body{margin:0;background:#131514;color:#f3f5f3;font:14px system-ui} .bar{width:28px;background:#45b777}",
              html: "<body><p>Contacts per list</p><div style='display:flex;align-items:flex-end;gap:8px;height:80px'><div class='bar' style='height:80px' title='Sua primeira lista: 1'></div><div class='bar' style='height:4px' title='Other lists: 0'></div></div></body>",
              jsFunctions: "",
              jsExpressions: [],
            },
          },
        };
      }
      return { text: "Here is the chart of contacts per list." };
    }
    return [
      { tool: { name: "search_catalog", input: { query: "delete list" } } },
      { tool: { name: "get_action", input: { actionId: DELETE } } },
      { tool: { name: "execute_action", input: { actionId: DELETE, path: { listId: 7 } } } },
      { text: "The list was **not** deleted." },
    ][toolResults] ?? { text: "Done." };
  });
  app = await startApp(fake.url);
  browser = await chromium.launch({ channel: "chrome" });
  page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10_000);
}, 60_000);
afterAll(async () => { await browser?.close(); app?.close(); fake?.close(); });

/** Straight to a chat: the setup also asks for a real Brevo key, which tests do not have. */
const openChat = async () => {
  const { id } = await (await fetch(`${app.url}/api/threads`, { method: "POST" })).json() as { id: string };
  await page.goto(`${app.url}/chat/${id}`);
};
const ask = async (text: string) => {
  await openChat();
  await page.getByRole("textbox").fill(text);
  await page.keyboard.press("Enter");
};

it("starts with one question at a time, explains a bad key and saves a good one on its own without exposing it", async () => {
  await page.goto(app.url);
  await page.waitForURL("**/start?step=model");
  await page.getByText("Step 1 of 4").waitFor();
  await page.getByLabel("LLM API key").fill("sk-ant-wrong");
  await page.keyboard.press("Enter");
  await page.getByText("Anthropic rejected this key").waitFor();
  await page.getByLabel("LLM API key").fill(KEY);
  await page.getByText("Step 2 of 4").waitFor();
  await page.goto(`${app.url}/start?step=ready`);
  await page.getByText("Step 2 of 4").waitFor();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByText("Anthropic key saved").waitFor();
  expect(await (await fetch(`${app.url}/api/state`)).text()).not.toContain(KEY);
  expect(await page.content()).not.toContain(KEY);
}, 30_000);

it("shows each step, waits for approval and sends nothing when declined", async () => {
  await ask("Delete list 7");
  const approval = page.getByRole("alertdialog");
  await approval.waitFor();
  expect(await approval.innerText()).toContain("listId");
  await page.getByRole("button", { name: "Don’t run" }).click();
  await page.getByText("You did not approve this, so nothing was sent.").waitFor();
  await page.getByText("The list was not deleted.").waitFor();
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByText("The list was not deleted.").waitFor();
  expect(await page.getByText("Searched the catalog for").count()).toBe(1);
}, 40_000);

it("caches the static prompt and never gives the model a key", () => {
  expect(fake.requests.length).toBeGreaterThan(3);
  for (const raw of fake.requests) {
    expect(raw).not.toContain(KEY);
    expect((JSON.parse(raw) as { system: { cache_control?: unknown }[] }).system.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
  }
});

it("continues a conversation that has tool calls in it", async () => {
  await page.getByRole("textbox").fill("Thanks, and the wait?");
  await page.keyboard.press("Enter");
  await page.getByText("Planning next steps").waitFor();
  await page.getByRole("button", { name: /stop/i }).click();
  await page.getByText("Planning next steps").waitFor({ state: "detached" });
}, 30_000);

it("starts the next message empty after sending a ready-made idea", async () => {
  await openChat();
  await page.getByRole("button", { name: "Show my contact lists" }).click();
  await page.waitForFunction(() => document.querySelector("textarea")?.value.startsWith("Show my contact lists"));
  await page.keyboard.press("Enter");
  await page.locator(".bubble", { hasText: "Show my contact lists" }).waitFor();
  await page.getByPlaceholder("Ask for something else…").waitFor();
  expect(await page.getByRole("textbox").inputValue()).toBe("");
}, 30_000);

it("draws a chart in the conversation when asked", async () => {
  await ask("Create a simple chart with contacts amount per list");
  await page.getByText("Here is the chart of contacts per list.").waitFor();
  const frame = page.locator(".messages iframe").first();
  await frame.waitFor();
  expect(await page.locator(".messages iframe").count()).toBeGreaterThan(0);
  expect(fake.requests.some((raw) => raw.includes("generateSandboxedUi"))).toBe(true);
}, 40_000);

it("says what to do when the provider rejects the key mid-chat", async () => {
  await ask("reject this");
  await page.getByText("The language model rejected your key").waitFor();
  expect(await page.getByRole("button", { name: "Try again" }).isVisible()).toBe(true);
}, 30_000);

it("does not call a spend limit a busy model", async () => {
  await ask("limit this");
  await page.getByText("reached its spend limit").waitFor();
}, 30_000);

it("searches the catalog and opens an action by keyboard", async () => {
  await page.goto(`${app.url}/catalog`);
  await page.getByLabel("Search actions").fill("delete a list");
  const link = page.getByRole("link", { name: /^Delete a list/ }).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL("**action=*");
  await page.getByRole("heading", { level: 1, name: "Delete a list" }).waitFor();
}, 30_000);

it("opens the architecture from the sidebar with its diagrams live", async () => {
  await page.goto(`${app.url}/catalog`);
  await page.getByRole("link", { name: /^Architecture/ }).click();
  await page.waitForURL("**/architecture");
  await page.frameLocator('iframe[title="How one agent turn runs"]').locator('html[data-motion="live"]').waitFor({ state: "attached" });
  await page.getByRole("button", { name: "System" }).click();
  await page.frameLocator('iframe[title="System architecture"]').locator('html[data-motion="live"]').waitFor({ state: "attached" });
}, 30_000);

it("starts over from Vault, in every open tab, only after a clear yes", async () => {
  // Setup needs a key Brevo accepts, so this one goes straight into the vault.
  process.env.BREVO_AGENT_DATA_DIR = app.dataDir;
  const { saveSecret } = await import("../../src/server/vault/vault.ts");
  saveSecret("product_api_key", "xkeysib-e2e");
  (await import("../../src/server/db.ts")).closeDb();
  const other = await page.context().newPage();
  await other.goto(`${app.url}/catalog`);
  await page.goto(`${app.url}/connect`);
  const start = page.getByRole("button", { name: "Start over" });
  await start.click();
  await page.getByRole("alertdialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").waitFor({ state: "detached" });
  expect(await (await fetch(`${app.url}/api/state`)).text()).toContain('"provider":"anthropic"');
  await page.waitForFunction(() => document.activeElement?.textContent === "Start over");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Erase everything" }).click();
  await page.waitForURL("**/start?step=model");
  await page.getByLabel("LLM API key").waitFor();
  await other.waitForURL("**/start?step=model");
  await other.close();
  expect(await (await fetch(`${app.url}/api/threads`)).json()).toEqual({ threads: [] });
}, 30_000);
