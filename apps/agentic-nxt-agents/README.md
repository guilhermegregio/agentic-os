# agentic-nxt-agents

App web para operar, por produto (Musculação, Força para Corredores, Corrida), os agents
de geração de treino da NXT **sem nunca fazer deploy**: ver o que está no ar (main) e o
que está sendo mexido (worktrees), pedir ajustes ao operador (Claude), conferir o
pareamento das perguntas da anamnese, gerar treinos no Lab, ver o run com os cards reais
do app, validar, dar feedback e acompanhar a qualidade.

Plano, decisões e contrato vivem no vault (`kb`): plano `agentic-nxt-agents`, contrato
`agentic-os/behaviors/agentic-nxt-agents.feature.md`.

| Projeto Nx | Caminho | O que é |
| --- | --- | --- |
| `agentic-nxt-agents` | `server/` | API Hono (porta 4748). Cada pasta de `server/` com `routes.ts` é uma feature descoberta no boot: `works` (trabalhos + operador), `lab` (geração e runs), `quality` (validação, feedback, Qualidade), `sync` (checagens técnicas), `products` (Início/Produto), `preview` (Vite dos cards de um worktree do app) |
| `agentic-nxt-agents-web` | `web/` | Vite + React + Tailwind (porta 5178, proxy `/api` → 4748) |
| `@agentic-os/nxt-domain` | `packages/nxt-domain/` | registry dos 3 repos NXT, catálogo de perguntas × lugares, fluxos do Mastra, drift checks |

## Repos NXT

O app lê três repos (a **main** de cada um é "no ar"; trabalhos rodam em worktrees no
layout do `wtree`, `<NXTAG_WORKTREES_DIR>/<repo>-<branch>`):

| chave | repo | default |
| --- | --- | --- |
| `app` | nxt-app-workout (anamnese, preferências, resumo do plano, cards) | `~/code/nxt-app-workout` |
| `mastra` | nxtapp-vps (Mastra, scripts determinísticos, n8n) | `~/code/nxtapp-vps` |
| `agents` | nxt-training-agents (skills, graders, evals) | `~/code/nxt-training-agents` |

O app **nunca escreve nas mains**: cria worktrees na branch do trabalho e o guard do
operador nega o resto (ver abaixo).

## Rodar

```bash
pnpm install
NX_TUI=false pnpm nx start agentic-nxt-agents --outputStyle=static   # API em http://127.0.0.1:4748 (dev = com watch)
NX_TUI=false pnpm nx dev agentic-nxt-agents-web --outputStyle=static # web em http://127.0.0.1:5178
```

Os dois ficam vivos: rode cada um num pane. O web com `VITE_MOCK=1` (ou `?mock=1` na
URL, até `?mock=0`) usa os dados fictícios do protótipo; sem isso, erro da API aparece
como erro — não há mock implícito.

Gates: `pnpm nx run-many -t typecheck,test,lint` e `pnpm nx build agentic-nxt-agents-web`.

### Envs `NXTAG_*`

Lidas só em `server/boot/config.ts` (as libs recebem tudo no boot). O `.env` da raiz é do
jarvis: para usar um arquivo, aponte `NXTAG_ENV_FILE` (relativo à raiz do repo); o que já
está no shell vence o arquivo. Lista comentada em `.env.example` (seção agentic-nxt-agents).

| env | default | para quê |
| --- | --- | --- |
| `NXTAG_PORT` / `NXTAG_HOST` | `4748` / `127.0.0.1` | API; fora do loopback exige `NXTAG_TOKEN` (header `x-nxtag-token` ou `?token=`) |
| `NXTAG_DATA_DIR` | `~/.local/state/agentic-nxt-agents` | trabalhos, runs (`runs/<id>.json`), feedback, sessões, procs |
| `NXTAG_APP_REPO` / `NXTAG_MASTRA_REPO` / `NXTAG_AGENTS_REPO` | `<NXTAG_CODE_DIR>/<repo>` | mains "no ar" |
| `NXTAG_CODE_DIR` / `NXTAG_WORKTREES_DIR` | `~/code` / `~/code/worktrees` | base dos repos e dos worktrees |
| `NXTAG_KB_VAULT` | `nxt` | vault onde cada trabalho vira plano `kb dev` |
| `NXTAG_KB_CONFIG` / `NXTAG_KB_STATE_DIR` | `~/.config/kb/config.json` / `~/.local/state/kb` | harness `kb` |
| `NXTAG_OPERATOR` | usuário do SO | quem valida (vai para "Pronto para produção") |
| `NXTAG_MAX_RUNNING` / `NXTAG_CLAUDE_BIN` | `2` / `which claude` | sessões do operador (Claude Agent SDK) |
| `NXTAG_MAX_PROCS` / `NXTAG_NX_TIMEOUT_MS` / `NXTAG_ACTIVITY_STALE_HOURS` | `8` / `30000` / `6` | processos gerenciados (Mastra local, previews), `nx graph`, atividade |
| `NXTAG_WEB_PORT` / `NXTAG_API_PORT` | `5178` / `4748` | portas do Vite e do proxy (o preview por worktree usa as mesmas) |
| `NXT_APP_ROOT` | `~/code/nxt-app-workout` | raiz de onde o Vite importa os cards (`WorkoutView`) |

### Pré-requisitos do Mastra local (gerador "workflow completo")

O gerador "só script" roda direto (um `tsx` por geração, com `cwd` no pacote do script).
O "workflow completo" sobe o `mastra dev` do `nxtapp-vps` (main ou worktree) como processo
gerenciado e só começa se:

- `apps/nxt-agents/.env` (do worktree ou, no que faltar, da main) tem `OPENROUTER_API_KEY`;
- `DATABASE_URL` aponta para um Postgres **local** que responde — suba só o banco:
  `docker compose -f docker/dev/docker-compose.dev.yaml up -d postgres-dev` (nunca `make dev`);
- nenhum `.env*` que o `mastra dev` lê tem `DATABASE_URL` de produção (a geração é
  recusada antes de começar).

Sem chave ou banco, a tela Testar diz o que falta e nenhum run quebrado fica como sucesso.

## Guard de deploy

O operador roda no `AgentSession` com `cwd` no worktree do trabalho e o guard
(`server/operator/guard.ts`, hook `PreToolUse` + `canUseTool`) nega:

- deploy/push, mesmo disfarçado (`cd x &&`, `bash -c`, `eval`, `$(…)`, `pnpm exec`, `ssh`):
  `git push`, `make deploy*`/`*prod*`/`sync-vps*`/`seed-skills-prod`, `scripts/deploy*.sh`,
  `fly deploy`, `supabase db push`, `mastra deploy`;
- Edit/Write/MultiEdit/NotebookEdit fora dos worktrees do trabalho;
- escrita via Bash na main dos repos NXT: redirecionamento (`>`, `>>`, `&>`), `tee`,
  `sed -i`/`perl -i`, `cp`/`mv`/`rm`/`touch`/`mkdir`/`ln`/`dd of=`…, e
  `git commit|checkout|reset|…` com `-C <main>` ou depois de `cd <main>` na mesma linha.
  O `cd` é acompanhado dentro do comando a partir do `cwd` da sessão.

Comandos de desenvolvimento (testes, `pnpm verify`, graders, Mastra local, `make seed-skills`)
seguem liberados. Merge e deploy são sempre do humano: o app mostra o roteiro.

## e2e

```bash
NX_TUI=false pnpm nx e2e agentic-nxt-agents --outputStyle=static
```

Playwright com o Chromium do nixpkgs: o target exporta `PLAYWRIGHT_BROWSERS_PATH` de
`nix build nixpkgs#playwright-driver.browsers` (se já não estiver no env) — a versão de
`@playwright/test` fica fixada na do `playwright-driver` do nixpkgs. Sobe sozinho, nas
portas 4767 (API) e 5187 (web):

- `e2e/server.ts`: o app real com todas as features, mas sobre um **sandbox**
  (`~/code/.scratchpad/agentic-nxt-agents-e2e`, `NXTAG_E2E_DIR`): `app` = fixture do
  `nxt-domain` (com a preferência desencontrada de Força para Corredores), `mastra` e
  `agents` = `git clone --shared` das mains reais (sem remoto) com os `node_modules` do
  Mastra linkados. Sessão do operador falsa (sem Claude) que tenta deploy e escrita na
  main — o guard real nega —, kb falso em memória e `POST /api/__e2e/works/:id/operate`
  fazendo o papel do operador (commit no worktree + plano com a task em review).
- `e2e/flow.spec.ts`: pedir ajuste → trabalho → guard → worktrees → no ar × trabalho
  (piorou + pedir correção) → cards → feedback → enviar ao agent → rerun do topo
  comparando → validar → "Pronto para produção" → pareamento das perguntas → checagens.
  No fim, confere que as mains reais (`git status`, HEAD, branch, worktrees) não mudaram.
- `e2e/cards.spec.ts`: o card de um `parsed_data` fixo
  (`web/src/features/run/fixtures/advanced-w1.json`) na tela Run × na rota de preview
  isolada (a do iframe de worktree) × a baseline `e2e/baseline/`, com `pixelmatch`
  (tolerância `NXTAG_E2E_PIXEL_TOLERANCE`, default 0,2%). Mudou o card de propósito no
  app? Regrave com `NXTAG_E2E_UPDATE_BASELINE=1`. A comparação com o white-label rodando
  local não está na suíte: exige Supabase + login + uma linha de `microcycle` com o
  mesmo `parsed_data`.

Resultados e traces em `~/code/.scratchpad/agentic-nxt-agents-e2e-results`
(`NXTAG_E2E_OUTPUT`).
