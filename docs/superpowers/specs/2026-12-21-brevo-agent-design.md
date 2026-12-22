# Brevo Agent design

Status: approved by Tiago on 2026-12-21. Decisions marked "(builder's call)" were proposed by the AI assistant and accepted with the plan.

## Intent

Many products let signed-in users do more than their public API supports. This app discovers those business actions, turns them into a catalog, and proves that a fresh agent can execute them from the catalog alone. Brevo is the target; the engine must not depend on Brevo-specific code.

The audience is the review team (Flavio and Eduardo). They clone the repo, start it with one command, paste their keys, sign in to Brevo and watch discovery happen.

## Goals

- Catalog public actions from the official OpenAPI file without losing information.
- Discover private actions by free exploration of the signed-in product.
- Execute public and private actions from a chat, over HTTP, without driving the Brevo UI.
- Show evidence: a capture for every private action, and which ones a fresh agent repeated.

## Non-goals

- Hosting, multiple users, Docker, Python, Langflow.
- Manual recording of actions in the first version (builder's call).

## Anti-goals

- A catalog entry marked as working when nobody verified the effect.
- Secrets or personal data in the repository, the catalog, the examples or the model context.
- Discovery that sends messages, deletes data, spends money or invites people.

## Approaches considered for private discovery

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| Free exploration by an LLM-driven browser | Can find undocumented actions; costs more, less predictable | **Chosen by Tiago** |
| Gap-driven: compare help center and API, then look for each missing action | Predictable and cheaper; blind to undocumented actions | Not chosen. The help center is used only to measure coverage |
| Adopt Unbrowse as the engine | Least code; hides the part being evaluated | Rejected |
| Read endpoints from the JavaScript bundles | More coverage; more exposure to Brevo's terms | Rejected |

## Architecture

One Next.js app in TypeScript, Node 22+, SQLite in `.data/` (builder's call).

- `src/server/vault/`: AES-256-GCM encryption for the LLM key, the Brevo API key and the Brevo session. Write-only from the UI: values never come back to the browser. The model only sees references.
- `src/server/discovery/public/`: OpenAPI importer.
- `src/server/discovery/explorer/`: Playwright browser and the exploration agent.
- `src/server/discovery/capture/`: request and response recorder, redaction.
- `src/server/discovery/normalize/`: traffic to catalog actions.
- `src/server/catalog/`: schema, storage, search.
- `src/server/agent/`: chat agent, its three tools, and the HTTP executor.
- `src/server/products/`: per-product profile. Everything specific to Brevo lives here.
- `catalog/brevo/`: versioned catalog and redacted evidence shipped with the repo.

CopilotKit is used directly through its TypeScript `BuiltInAgent`; OpenIntelligentUI is not forked because it needs a Python service and a second paid key (builder's call).

### Discovery rules

- Breadth-first from the navigation menu; screens with the same structure are visited once.
- Stops on budget, on several screens in a row without a new endpoint, or when the user presses Stop.
- Code captures and redacts traffic. The LLM only names, describes and groups.
- Every ID used by an action points to the action that provides it.

### Safety rules

- During discovery all writes are blocked at the network layer by default. Only creating or editing test items made by the explorer may pass.
- Sending, deleting, billing and inviting never pass during discovery.
- In chat, those actions require the user's confirmation.

### Chat agent

Three tools: `search_catalog`, `get_action`, `execute_action`. A new chat has no memory of discovery. The stable prompt prefix allows Anthropic prompt caching.

## Verification

- `passed` is only set when a fresh agent executed the action and an independent read confirmed the effect.
- An LLM judge scores description clarity and action selection. It never decides whether an action worked.
- LangSmith tracing is optional and off by default; traces are otherwise local (builder's call).

## Known risks

- Brevo may reject private calls made outside the browser. This is tested first. Fallback: issue the call from inside the signed-in page without clicking; that needs Tiago's decision.
- Google may refuse sign-in in an automated browser. The app recommends email and password.
- Free-plan accounts may not reach every screen. Those become known gaps.
- Brevo's terms restrict automated agents and reverse engineering. Only Tiago's own account is used, at a low request rate, and telling Flavio before the full exploration is recommended.
