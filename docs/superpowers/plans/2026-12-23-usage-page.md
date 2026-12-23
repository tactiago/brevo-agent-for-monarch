# Usage Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local Usage page with token totals by model and a detailed traces table.

**Architecture:** `usageReport()` reads `traces`, `threads` and `runs` from SQLite and returns parsed totals. `GET /api/usage` serves that report. The Usage page renders it with the existing page layout.

**Tech Stack:** Next.js, SQLite, SWR, existing CSS tokens.

**Spec:** `docs/superpowers/specs/2026-12-23-usage-page-design.md`

## Global Constraints

- Product UI in English.
- Tokens only, no cost.
- Secrets never appear on the page.
- LangSmith stays unused.

## Review Focus

- Malformed `usage` or `detail` JSON must not crash the report.
- A deleted chat must not produce a broken link.
- Discovery tokens must not be mixed into chat model totals.
- An empty database must return zeros and empty lists.
- Cache and reasoning fields missing from older rows must count as zero.

---

### Task 1: Usage report

**Files:**
- Create: `src/server/usage.ts`
- Test: `tests/integration/usage.test.ts`

**Interfaces:**
- Produces: `usageReport(): UsageReport`

- [ ] Write a failing test that inserts two traces for one model, one discovery run, and a deleted thread, then asserts totals, by-model rows, discovery tokens, and a missing chat.
- [ ] Implement `usageReport()`.
- [ ] Run `pnpm test tests/integration/usage.test.ts`.

### Task 2: Page and API

**Files:**
- Create: `src/app/api/usage/route.ts`, `src/app/(app)/usage/page.tsx`, `src/components/usage/Usage.tsx`
- Modify: `src/lib/api.ts`, `src/components/shell/Shell.tsx`, `src/app/app.css`, `DESIGN.md`, `README.md`

- [ ] Serve `usageReport()` from `GET /api/usage`.
- [ ] Add the Usage page, sidebar link, and table styles.
- [ ] Document the page.
- [ ] Run `pnpm test` and `pnpm typecheck`.
