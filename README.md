# Brevo Agent

A local web app that finds out what people can do in Brevo, turns it into a catalog an AI agent can use, and runs those actions from a chat. It covers the documented API (public actions) and what signed-in people do beyond it (private actions).

## Run it

You need Node 22.13 or later, [pnpm](https://pnpm.io) and Google Chrome.

```sh
pnpm install
pnpm dev
```

Open http://127.0.0.1:3000 and follow the steps, one per screen. The app opens the chat once both keys are saved. Only the sign-in can be skipped:

1. **Language model.** Paste a key from Anthropic (`sk-ant-`), OpenAI (`sk-`) or Google (`AIza` or `AQ.`). The app recognizes the provider, checks the key and lists its models.
2. **Product.** `brevo.com` is filled in. "Find sign-in options" opens the sign-in page and lists the ways to sign in.
3. **Brevo API key.** In Brevo, open Settings, SMTP & API, API Keys & MCP. The key starts with `xkeysib-`. Choose Full access, because a restricted key makes some actions fail. An SMTP or MCP key will not work.
4. **Brevo sign-in.** A separate Chrome window opens on Brevo's own page. Sign in the way you usually do, wait for your Brevo home page, leave the window open and choose "I'm signed in" in the app. The app connects to that window only then, reads the Brevo session, closes it and deletes its temporary profile.
5. **Ready.** Open the chat, or choose "Look for more actions" to start discovery and watch its progress live. You can skip discovery: the public and private actions from this project are already included. Running discovery on your own account updates the private catalog.

Everything can be changed later in Vault.

Then start a new chat and try:

> Create a contact for Eduardo (eduardo@example.com) and add him to the Newsletter list.

Keys and the session are encrypted in `.data/`, which Git ignores. They are only used by the local server. The model never receives them. To remove everything and see the first setup step again, open Vault and choose "Start over". It does not change your Brevo account or cancel your keys, so delete those in Brevo and at your model provider when you finish.

### Limit your keys

The file that unlocks the vault is in the same folder, so anyone who copies all of `.data/` can open it. Using the system keychain would close that gap, but it can add permission prompts and does not work on every machine. For a local review we chose the simpler setup, and recommend keys that are limited by themselves:

| Key | Spend limit | Expiry |
| --- | --- | --- |
| [Anthropic](https://platform.claude.com/docs/en/manage-claude/api-keys) | Monthly, on a workspace created for this app | From 3 hours, chosen when you create the key |
| [OpenAI](https://developers.openai.com/api/docs/guides/spend-limits) | Monthly hard limit on the key | Date chosen when you create the key |
| [Google](https://aistudio.google.com/docs/billing) | Monthly cap on the project | None, so delete the key afterwards |
| [Brevo](https://app.brevo.com/settings/keys/api) | Does not apply | From 7 days |

Providers can take some minutes to enforce a limit, so spending may pass it slightly. Full discovery stops at 1.5 million tokens or 45 minutes. The token cap covers exploration and naming. Each screen is limited to 8 model steps, and each page view sent to the model is cut at 8,000 characters. When you finish, delete the keys and choose "Forget" next to the Brevo sign-in.

## How it works

```mermaid
flowchart LR
  Docs[Official OpenAPI file] --> Catalog
  Browser[Signed-in browser] --> Guard[Network guard] --> Capture[Redacted captures] --> Catalog
  Chat --> Agent -->|search, read, run| Catalog
  Agent --> Executor -->|plain HTTP| Brevo
  Vault[Encrypted vault] --> Executor
```

**Public actions** come from Brevo's OpenAPI file, converted by code. `pnpm catalog:public` compares every value with the source.

**Private actions** come from free exploration. A model walks through the signed-in app in a browser and tries what it finds, using test items. Code records the requests behind each click, removes secrets and infers the input and output shapes. The model only names and describes them. It can raise an action's risk level but never lower it. Exploration keeps each screen's conversation append-only, caches the prompt prefix, and uses low effort. If the token budget runs out while naming, the run keeps the actions already named.

**The network guard** decides what leaves the browser during discovery. It blocks every change except creating test items, named `agent-test-…`, and editing items the run itself created. It matches both the ID and the kind of item, because list 7 and contact 7 can both exist. Sending, deleting, buying and changing access are blocked, whatever the model tries. A blocked request is still cataloged, without a response.

**The chat agent** starts with no memory of discovery and has three tools: `search_catalog`, `get_action` and `execute_action`. It calls Brevo over HTTP, with no browser. When a chart or another visual helps, it draws that view in the conversation. Sending, deleting, billing and access changes wait for your approval on screen, and the model has no way to approve them.

## The catalog

The repository includes the catalog from this account: 326 public actions, 83 private actions and 18 labeled both. Each private action has a redacted capture. The app loads every catalog file in `catalog/brevo/` on first start:

| File | Content | How to get it |
| --- | --- | --- |
| `public.json` | Actions from the official API | Included |
| `private.json` | Actions found while signed in, each with a redacted capture | Included. `pnpm catalog:export` after a new discovery |
| `replays.json` | What each fresh agent ran, and the separate read that checked it | Included. `pnpm catalog:export` after replay |
| `coverage.json` | Tasks from Brevo's help center, with and without a matching action | `pnpm coverage` |

Replay on this account marked 121 actions verified, 29 failed and 277 untested. Of the 101 private or shared actions, 77 passed. The run stopped at the token limit after 159 attempts.

Each action has an ID, a plain description, visibility (`public`, `private` or `both`), what it needs (API key or sign-in), risk, a JSON Schema for input and output, errors, where its IDs come from, which read confirms it, evidence and replay status.

An action is marked **verified** only when a fresh agent ran it and a second call, made by code outside the agent, confirmed the result:

- For a change, the second call must find the exact test value.
- For a read, it must return the same fields.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit and integration tests, no keys needed |
| `pnpm test:e2e` | The built app in Chrome with a local stand-in for the model |
| `pnpm evals` | 20 requests on a simulated account. Code checks the calls, a model judges clarity and honesty |
| `pnpm discover` | Discovery from the terminal (`--screens 10` for a short run) |
| `pnpm replay` | Replays actions, one fresh agent each (`--visibility private --limit 20`) |
| `pnpm coverage` | Compares the catalog with Brevo's help center |
| `pnpm catalog:export` | Writes the local catalog to `catalog/brevo/`, and refuses if it finds a saved secret |

The last five use the keys saved in Vault. `replay` creates test items in your account and lists them at the end. With `--clean` it also tests delete actions, only on items it created itself, and removes what is left.

Every agent run is traced in `.data/app.db` (table `traces`) with steps, tokens and cache use. Open **Usage** in the sidebar to see totals by model, a bar chart of those totals, and the trace table. Discovery tokens are listed apart, from the discovery runs. LangSmith stays off unless you set the variables in `.env.example`.

## Decisions and assumptions

- **One TypeScript app.** Next.js, SQLite built into Node and CopilotKit for the chat. No Docker or second service to set up.
- **Search instead of loading the whole catalog.** Hundreds of schemas would not fit well in a prompt. Three fixed tools also keep the start of the prompt stable, so Anthropic's cache can reuse it.
- **Word search, no embeddings.** It needs no third key and is enough for a few hundred short titles. "List" and "Get" count as the same verb, and the category is scored with the title, so a public "Get all the lists" still ranks for "contact lists".
- **Other products.** What is specific to Brevo lives in `src/server/products/brevo.ts`. For another URL the app detects sign-in methods and explores with a generic profile. Only Brevo has been tested.
- **Private endpoints are not a contract.** Brevo can change them at any time. Running discovery again updates them.

## Known gaps

- Replay stopped at the 2 million token limit after 159 of 327 queued reads and writes. 121 actions are verified, 29 failed and 277 remain untested.
- Most failures are free-plan or product limits: corporate account, WhatsApp, eCommerce, consent groups, Enterprise APIs. Four private writes returned 400: three contact-import steps and creating a contact list in the signed-in app.
- Twenty private or shared actions are still untested, including deleting an import, three private reads (`forms.get_form_private`, `forms.get_form_share_code_private`, `senders.check_sender_private`) and several writes. Replay skips sends, billing, access changes and deletes unless `--clean` is set.
- The help center coverage report has not been generated.
- Discovery still checks the token budget between screens and between naming batches, so the current screen or batch can finish slightly over 1.5 million tokens.
- The sign-in window has no automated test, because it needs a real account.
- Test items created during discovery and replay may still be in the Brevo account.

With more time: finish the remaining replay, including deletes with `--clean`; generate `coverage.json`; and run discovery again on the reviewer's own account.

Open work is tracked in the repository's issues.
