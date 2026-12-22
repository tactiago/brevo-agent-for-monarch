# DESIGN.md · Brevo Agent

> If this file and the code disagree, the code wins until the person decides. Note the conflict under Open questions.

Status: draft, waiting for Tiago's approval.

## Product

Local web app that discovers what Brevo can do, turns it into a catalog of actions and lets an agent run them from a chat. Used on a laptop, first by the two people reviewing the challenge at Monarch.

Main job: ask for something in the chat and see it done and confirmed.

Screens: connect (keys and sign-in), chat, discovery chat (live progress), catalog, action detail.

## Audience and voice

Technical reviewers who will not read a manual. English only. Plain, short sentences that say what happened and what to do next.

## Mood

Words: simple, beautiful. Never like: (open, see Open questions).

## Brand

- Main color: green. It replaces the blue of the reference.
- Starting point for the scale: the green already in the reference's tokens, `rgb(34,197,94)` at step 500 (assumed).
- No logo and no use of Brevo's or Monarch's logo as our own (assumed).
- Font: system sans (assumed).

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
- WCAG AA contrast and full keyboard use (assumed).
- Laptop first, usable on a phone (assumed).

## Decisions log

- 2026-12-21 — Own interface on CopilotKit's headless hooks, no OpenIntelligentUI fork — the fork needs Python and a second paid key.
- 2026-12-21 — Green as the main color — Tiago's choice.

## Open questions

- What should it never look like?
- Light and dark, or light only?
- Everything marked "(assumed)" above.
