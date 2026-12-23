# Next steps

Improvement opportunities for the Brevo agent after the take-home. These IDs are planning notes. The approved design still keeps hosting, multiple users, Docker, Python and Langflow outside the submitted app.

The prompt for this list was a production-grade Agentic AI diagram: WAF and API gateway, OAuth2/JWT/RBAC, input guardrails, FastAPI and LangGraph, planner/research/validator agents, a model gateway, RAG and tools, Redis and a database, output guardrails, and LangSmith/Datadog/OpenTelemetry.

Each diagram layer is treated as a **control**. FastAPI, LangGraph, Redis, a WAF appliance and OAuth2 are implementations of those controls. The next step is to choose the control that fits the horizon, then pick an implementation.

## Approaches

Three ways to plan the next version:

| Approach | What it does | Trade-off |
| --- | --- | --- |
| Copy the diagram | Add FastAPI, LangGraph, Redis, WAF and OAuth2 as named products | Looks complete on a slide. Spends the next cycle on stack names, and leaves the controls this app already has in code. |
| Stay with a control map of the current app | Walk through Host checks, the vault, the network guard, human approval and replay | Accurate for a code tour. Thin as a plan for more time, and silent on a hosted product. |
| Two horizons | Horizon A hardens the local reviewer app on the current stack. Horizon B describes a shared service. | **Chosen.** Horizon A is the “with more time” plan. Horizon B is the system-design plan. |

Horizon A keeps Next.js, SQLite, CopilotKit and the three chat tools. Horizon B starts only when the product has to serve more than one person.

## Starting point

The app already treats the model as untrusted for side effects. Discovery writes are blocked at the network ([`src/server/discovery/explorer/guard.ts`](../../src/server/discovery/explorer/guard.ts)). Chat sends, deletes, billing and access wait for a person ([`src/server/agent/confirmations.ts`](../../src/server/agent/confirmations.ts)). Vault secrets stay on the server ([`src/server/vault/vault.ts`](../../src/server/vault/vault.ts)). The executor calls only HTTPS product hosts and injects credentials last ([`src/server/agent/executor.ts`](../../src/server/agent/executor.ts)). `passed` requires a fresh agent plus an independent read ([`src/server/replay/replay.ts`](../../src/server/replay/replay.ts)). The Usage page shows local token use and chat traces ([`src/server/usage.ts`](../../src/server/usage.ts)).

Those controls were built for one reviewer on `127.0.0.1`. The next steps extend them.

Current shape, by control:

- **Edge.** [`src/proxy.ts`](../../src/proxy.ts) accepts a local Host and the same Origin. [`package.json`](../../package.json) binds the server to `127.0.0.1`.
- **Identity.** One person, no app login. Catalog access is `none`, `api_key` or `session`.
- **Input.** Zod on HTTP bodies. Discovery redacts snapshots before the model sees them. `execute_action` checks missing required fields ([`missingFields`](../../src/server/agent/executor.ts)). Chat history arrives from the browser ([`src/app/api/copilotkit/[[...slug]]/route.ts`](../../src/app/api/copilotkit/[[...slug]]/route.ts)).
- **Workflow.** Chat stops at 16 steps. Discovery stops on screens, tokens, time or a dry spell. Replay stops at 14 steps and 180 seconds. A restart marks a running discovery as failed ([`closeOrphanRuns`](../../src/server/discovery/runs.ts)).
- **Orchestration.** One agent, three tools. Approval is a parked tool call. Replay keeps unattended runs on test items.
- **Models.** One person-chosen model for chat, exploration and naming ([`src/server/llm/providers.ts`](../../src/server/llm/providers.ts)).
- **Retrieval and tools.** Lexical catalog search ([`searchActions`](../../src/server/catalog/store.ts)). Tools run on the server.
- **State.** SQLite in `.data/` ([`src/server/db.ts`](../../src/server/db.ts)). One discovery at a time, locked in process.
- **Output.** Secrets are stripped from tool results. Replay confirms the effect. Chat asks the model to confirm with `verifyWith`.
- **Observability.** Traces in SQLite, the Usage page, optional LangSmith, and `pnpm evals`.

## Horizon A — local reviewer app

Keep the current stack. Each item is a next step on this computer.

- **PA-01 Input schema.** Validate `execute_action` input against the action’s JSON Schema (types, enums, extra fields) before any Brevo call.
- **PA-02 Server-owned history.** Load the thread from SQLite and append the new user message. Treat browser-supplied tool results and assistant turns as display state. `PATCH /api/threads/[id]` can still rename a chat.
- **PA-03 Injection evals.** Add cases where catalog text, tool results, or the user message try to skip approval, read a key, or run a send. Pass when code refuses.
- **PA-04 Chat budget.** Cap tokens, and optionally estimated cost, per chat turn and per day, beside the 16-step cap. Stop with a clear message.
- **PA-05 Grounded writes in chat.** After a successful write, run `verifyWith` (or the catalog’s independent read) in code and show confirmed / unconfirmed in the UI.
- **PA-06 Idempotent retries.** On timeout or 5xx for a write, read first to see whether the effect already happened. Store an idempotency key per thread + action + input hash.
- **PA-07 Durable discovery.** Persist explorer queue, seen screens and guard ownership so a restart can resume or discard. Check the token budget during naming as well as between screens.
- **PA-08 Local abuse limits.** Rate-limit chat turns, discovery starts and vault writes on localhost, to protect LLM spend and the Brevo account. Cap request body size.
- **PA-09 Audit on Usage.** Usage already shows model, tokens, tools, duration and finish reason. Add executions, approvals, declines and expiries. Keep secrets and raw personal data off that view.

Suggested order with little time: PA-01, PA-02, PA-05, PA-03, then PA-09. Those are the steps a reviewer meets from the chat.

## Horizon B — shared hosted service

Start here when more than one person uses the app. This is a new product shape, with the same catalog, vault idea and approval gate.

- **PB-01 Identity.** App login with a real session. OAuth2 or an equivalent hosted IdP. Every request carries a user and a tenant.
- **PB-02 Authorization.** Roles for saving keys, starting discovery, chatting, approving a risky action, exporting the catalog, and reading traces. A reviewer role can watch with no Brevo session of its own.
- **PB-03 Edge.** TLS, a WAF or gateway, per-user and per-tenant rate limits, body-size caps, and a request ID on every call.
- **PB-04 Secrets.** Per-tenant vault. Master key in a KMS or the host secret store. Secrets stay out of traces, evals and model context.
- **PB-05 Input guardrails.** PA-01 through PA-03, plus a PII policy per tenant for what may enter the model and what may be stored.
- **PB-06 Server-owned conversation state.** The server is the source of truth for threads, including when more than one app instance is running.
- **PB-07 Durable workflows.** Discovery, chat turns and approval waits survive process restart and deploy. A queue holds work. LangGraph is one way to write that graph; a durable job table is another.
- **PB-08 Tool authorization.** Catalog allowlist, product host allowlist, risk class, and the discovery network guard, enforced in code for every tenant.
- **PB-09 Human approval as a durable job.** Store the wait. Record approve, decline and expiry as audit events.
- **PB-10 Budgets.** Tokens, estimated cost and tool-call counts per turn, per day and per tenant. Hard stop, visible to the user.
- **PB-11 Model gateway.** Route by task: a cheaper model for naming, a stronger model for chat and exploration. Fall back when a provider is down. Provider keys stay in the vault.
- **PB-12 Retrieval.** Keep lexical search while the catalog is a few hundred actions. Add embeddings when recall fails evals. Scope catalog reads to the tenant’s product.
- **PB-13 Persistence.** A shared database. A lock so two instances cannot run discovery on the same tenant. Redis is useful for rate limits, locks and short-lived approval waits.
- **PB-14 Output guardrails.** Tenant PII masking on stored results and traces. Grounding check before a success claim, as in PA-05.
- **PB-15 Observability.** OpenTelemetry traces across HTTP, model calls and tool calls. Metrics for latency, token use, approval wait and tool error rate. An audit log. Evals in CI. LangSmith or Datadog can sit on top of OpenTelemetry.
- **PB-16 Multi-instance.** Discovery, chat stop and vault writes stay safe with two app processes. Replace the in-process `BusyError` lock with a shared lock.

## How the diagram maps onto the horizons

| Diagram layer | Horizon A | Horizon B |
| --- | --- | --- |
| WAF and API gateway | PA-08 | PB-03 |
| Authentication and authorization | Vault and host allowlist stay as they are | PB-01, PB-02, PB-04 |
| Input guardrails | PA-01, PA-02, PA-03 | PB-05 |
| Workflow, state, limits | PA-04, PA-07 | PB-07, PB-16 |
| Agent orchestration | PA-05, PA-06 | PB-08, PB-09, PB-10 |
| Model gateway | Keep one chosen model | PB-11 |
| RAG and tools | Keep lexical search | PB-12 |
| Redis and database | SQLite, plus durable discovery state | PB-13 |
| Output guardrails | PA-05 | PB-14 |
| Observability | PA-09 | PB-15 |

A planner / research / validator split stays optional. Catalog search already plays the research role. Replay already plays the validator role. Horizon A adds the same independent read to chat (PA-05).

## Interview notes

**Why this stack for the take-home?** One TypeScript app a reviewer starts with `pnpm dev`. The controls that matter are the network guard, the approval gate, the vault and independent replay.

**Why login waits for Horizon B?** One person runs the app on their computer. Host and Origin checks fit that setting. A shared service needs PB-01 and PB-02.

**Why SQLite waits for Horizon B?** One process, one file. Redis and a shared database become useful when two instances share rate limits, locks and approval waits.

**What would you do with more time?** Horizon A, in the suggested order. Then Horizon B, if the product is hosted.

**Where is the model untrusted today?** Discovery writes, chat risk classes, credential injection, host allowlist, redaction, and `passed`. Files: [`guard.ts`](../../src/server/discovery/explorer/guard.ts), [`confirmations.ts`](../../src/server/agent/confirmations.ts), [`executor.ts`](../../src/server/agent/executor.ts), [`replay.ts`](../../src/server/replay/replay.ts).
