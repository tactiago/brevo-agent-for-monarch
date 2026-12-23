# DESIGN.md · Brevo Agent

> If this file and the code disagree, the code wins until the person decides. Note the conflict under Open questions.

Status: approved by Tiago on 2026-12-21.

## Product

Local web app that discovers what Brevo can do, turns it into a catalog of actions and lets an agent run them from a chat. Used on a laptop, first by the two people reviewing the challenge at Monarch.

Main job: ask for something in the chat and see it done and confirmed.

Screens: setup (first run, one step per screen), Vault (keys and sign-in), chat, discovery chat (live progress), catalog, action detail, usage, architecture.

## Audience and voice

Technical reviewers who will not read a manual. English only. Plain, short sentences that say what happened and what to do next.

## Mood

Words: simple, beautiful. Never like: a generic AI site (gradients, glows, sparkle icons), a copy of Brevo, neon green or a hacker look.

## Brand

- Main color: green. It replaces the blue of the reference.
- Starting point for the scale: the green already in the reference's tokens, `rgb(34,197,94)` at step 500.
- No logo and no use of Brevo's or Monarch's logo as our own.
- Font: system sans.

## References

- [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) (MIT) — take: overall look of the chat, sidebar and composer; avoid: the blue.
- [CopilotKit](https://github.com/CopilotKit/CopilotKit) and OpenIntelligentUI — take: results shown as interface pieces inside the chat, when useful.
- Grok Bot's vault — take: masked field, a saved value never shown again, "Replace".

## Constraints

- Simple but beautiful animations when the first chat opens. They respect the system's reduced-motion setting.
- Progress text such as "Planning next steps" and "Thinking" before the final answer, tied to what the agent is really doing.
- Discovery shows its progress live.
- The sidebar makes clear that chats use the catalog, and links to the catalog page to request a new search.
- Public and private actions must be easy to tell apart, and never by color alone.
- Dark theme only.
- WCAG AA contrast and full keyboard use.
- Laptop first, usable on a phone.

## Decisions log

- 2026-12-21 — Own interface on CopilotKit's headless hooks, no OpenIntelligentUI fork — the fork needs Python and a second paid key.
- 2026-12-21 — Green as the main color — Tiago's choice.
- 2026-12-21 — Dark theme only — Tiago's choice; it also halves the states to check.
- 2026-12-21 — Foundations approved (`src/app/tokens.css`, `src/app/interaction.css`, board in `design/foundations.html`): quiet greys, solid green only on the main action.
- 2026-12-21 — Five screens built (`src/components/`, layout in `src/app/app.css`) — approved by Tiago as screens and states. The red solid button appears only when approving a deletion.
- 2026-12-21 — Catalog filter counts follow the search text — a total next to filtered results was misleading.
- 2026-12-22 — Vault keeps its key in a local file, no system keychain — Tiago's choice, for a simpler review. The connect screen and README recommend spend limits and expiry dates instead.
- 2026-12-22 — A complete key is checked and saved as soon as it is pasted — Tiago's choice. The button stays for formats the app does not recognize.
- 2026-12-22 — Sign-in opens an ordinary Chrome window and the person confirms with "I'm signed in" — Google refuses sign-in in a controlled browser, so the app only looks after the person finishes.
- 2026-12-23 — Architecture page in the sidebar, with Archify diagrams that open in Live mode — Tiago's choice. The diagrams keep the Archify look.
- 2026-12-23 — First run is one step per screen with a thin progress bar and no sidebar — Tiago's choice. Both keys are required, only the sign-in can be skipped. Vault keeps every field on one page for later changes.
- 2026-12-23 — "Start over" at the end of Vault erases everything, including actions found on this computer, with no option to keep them — Tiago's choice. It asks once, in place, with "Keep everything" focused.
- 2026-12-23 — Usage page in the sidebar, tokens only, discovery counted apart from chat traces — Tiago asked for local token use without LangSmith.
- 2026-12-23 — By model on Usage adds horizontal bars of total chat tokens; the table stays for the split — Tiago asked for a chart there. Discovery stays out because it has no model split.
- 2026-12-23 — Charts and other visuals are drawn in the conversation with CopilotKit Open Generative UI — Tiago asked for the same in-chat chart as OpenIntelligentUI. The OpenIntelligentUI fork stays out.

## Open questions

- None.
