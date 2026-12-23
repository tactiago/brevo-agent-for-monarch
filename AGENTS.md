# Instruções para agentes

Este repositório contém o take-home challenge da vaga Senior AI Systems Engineer na Monarch: um app que descobre ações públicas e privadas da Brevo e deixa um agente novo executá-las.

## Fase atual

Implementação, autorizada por Tiago em 21/12/2026. O design aprovado está em [docs/superpowers/specs/2026-12-21-brevo-agent-design.md](docs/superpowers/specs/2026-12-21-brevo-agent-design.md).

## Fontes

1. Brief: [docs/context/02-brief-do-desafio.md](docs/context/02-brief-do-desafio.md).
2. E-mail: [docs/context/01-email-do-recrutador.md](docs/context/01-email-do-recrutador.md).
3. Requisitos com IDs: [docs/context/03-requisitos-do-sistema.md](docs/context/03-requisitos-do-sistema.md).
4. Decisões e pendências: [docs/context/07-divergencias-e-pendencias.md](docs/context/07-divergencias-e-pendencias.md).

Não invente requisitos. Em caso de dúvida, volte ao texto original transcrito.

## Regras

- Código, interface, nomes de arquivos e README do produto em inglês.
- Senhas, chaves de API e dados de sessão ficam fora do repositório, do catálogo, dos exemplos, dos logs e do contexto do modelo. Dados locais vão para `.data/`, que é ignorado pelo Git.
- O discovery nunca envia mensagens, exclui dados, gera cobrança ou convida pessoas.
- Uma ação só recebe `passed` quando um agente novo a executou e uma leitura independente confirmou o efeito.
- O que for específico da Brevo fica em `src/server/products/`, fora do motor.
- A explicação no corpo do e-mail de entrega é escrita por Tiago, sem assistência de IA. Não a redija.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
