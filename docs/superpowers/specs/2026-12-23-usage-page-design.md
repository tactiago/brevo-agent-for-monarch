# Usage page design

Status: approved by Tiago on 2026-12-23.

## Intent

Traces stay on this computer. LangSmith is not used. Reviewers need a simple page that shows token use by model and a detailed table of chat traces.

## Goals

- A Usage page in the sidebar, in the same layout as Catalog.
- Totals for chat runs: runs, tokens, input, output, cache read, reasoning.
- A table of those totals by model, with horizontal bars of total chat tokens above it.
- A detailed table of traces: time, model, duration, tokens, input, output, cache, reasoning, steps, finish reason, and the chat when it still exists.
- Discovery token use shown apart, because it is stored on discovery runs and is not in the traces table.
- Tokens only. No estimated cost and no price table.

## Non-goals

- LangSmith.
- Cost in currency.
- Recording discovery as traces.
- Editing or deleting traces from the page.

## Data

Chat traces live in `traces`. Each row stores the model, duration, the AI SDK usage object, and steps with tool names and targets.

Discovery runs live in `runs` with a single `stats.tokens` total and no model or cache split.

Malformed usage JSON counts as zero rather than breaking the page.

## Page

English copy. Dark theme and existing tokens. Tables use tabular numbers and scroll sideways on a narrow screen.

Empty: no chat traces and no discovery runs. The page says to start a chat.

Loading and load failure reuse the catalog skeleton and error line.

A chat link opens `/chat/[id]` when the thread still exists. A deleted chat shows as missing, without a link.
