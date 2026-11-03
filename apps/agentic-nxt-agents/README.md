# agentic-nxt-agents

App web para operar, por produto (Musculação, Força para Corredores, Corrida), os agents
de geração de treino da NXT. Com ele você vê o que está no ar (main) e o que está sendo
mexido (worktrees), pede ajustes ao operador (Claude), confere o pareamento das
perguntas da anamnese, gera treinos no Lab, vê o run com os cards reais do app, valida,
dá feedback e acompanha a qualidade. **O assistente nunca faz deploy.** Só um humano
admin publica, pela tela, por receita fixa (ver [Publicar](#publicar)). Abre do celular
pela tailnet, com token por pessoa (ver [Acessos e papéis](#acessos-e-papéis)).

Plano, decisões e contrato vivem no vault (`kb`): planos `agentic-nxt-agents`,
`agentic-nxt-acesso-remoto` e `agentic-nxt-regras-e-templates`, contratos
`agentic-os/behaviors/agentic-nxt-agents.feature.md`,
`agentic-os/behaviors/agentic-nxt-acesso-remoto.feature.md` e
`agentic-os/behaviors/agentic-nxt-regras-e-templates.feature.md`, ADR "Deploy pelo
agentic-nxt-agents só por humano admin, via receita fixa".

| Projeto Nx | Caminho | O que é |
| --- | --- | --- |
| `agentic-nxt-agents` | `server/` | API Hono (porta 4748). Cada pasta de `server/` com `routes.ts` é uma feature descoberta no boot: `works` (trabalhos + operador), `lab` (geração e runs), `quality` (validação, feedback, Qualidade), `sync` (checagens técnicas), `products` (Início/Produto), `preview` (Vite dos cards de um worktree do app), `rules` (regras por gerador, catálogo e "mudar regras"), `attachments` (anexos dos pedidos), `access` (tokens), `deploy` (Publicar) |
| `agentic-nxt-agents-web` | `web/` | Vite + React + Tailwind (porta 5178, proxy `/api` → 4748) |
| `@agentic-os/nxt-domain` | `packages/nxt-domain/` | registry dos 3 repos NXT, catálogo de perguntas × lugares, fluxos do Mastra, drift checks, regras por gerador (`ProductRules`, fonte única, extratores do script e da skill, mapa de cópias, `rules-parity`), leitor seguro de anexos (xlsx/csv) |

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
NX_TUI=false pnpm nx start agentic-nxt-agents --outputStyle=static   # build do web + web, API e previews em http://127.0.0.1:4748
```

O `start` depende de `agentic-nxt-agents-web:build` e serve tudo numa porta só (origem
única): o `web/dist` (assets com cache longo, `index.html` sem cache, fallback de SPA para
qualquer rota fora de `/api` e `/preview/<id>/`), a API e o proxy dos previews de cards.
Para desenvolver o web com HMR, use os dois de antes, cada um num pane:

```bash
NX_TUI=false pnpm nx dev agentic-nxt-agents --outputStyle=static     # API com watch em :4748
NX_TUI=false pnpm nx dev agentic-nxt-agents-web --outputStyle=static # web em http://127.0.0.1:5178 (proxy /api e /preview/wt-* → API)
```

O web com `VITE_MOCK=1` (ou `?mock=1` na URL, até `?mock=0`) usa os dados fictícios do
protótipo; sem isso, erro da API aparece como erro — não há mock implícito.

**Previews dos cards de worktree.** Um run de trabalho com worktree do `nxt-app-workout`
sobe um Vite do próprio web com `NXT_APP_ROOT=<worktree>` em loopback (`127.0.0.1:5190+`)
e `base: /preview/<id>/` (`<id>` = `wt-` + hash da raiz). A API faz proxy HTTP de
`/preview/<id>/*` para ele (sem HMR) com a mesma autorização (`ver`), e a tela Run embute
a URL relativa num iframe — o navegador nunca pede `127.0.0.1`. O iframe não manda o
header do token: o `GET /api/preview/cards` devolve um cookie opaco `nxtag_preview`
(HttpOnly, `SameSite=Strict`, `Path=/preview/`) que aponta, só na memória do server, para
o token; revogar o token corta o preview no pedido seguinte.

## Acessos e papéis

Cada pessoa (e cada aparelho) entra com um **token** `nxtag_<id>_<segredo>`. O servidor
guarda só o hash (scrypt), em `NXTAG_DATA_DIR/access/tokens.json`. A auditoria fica em
`access/audit.jsonl`. O token vai no header `x-nxtag-token`; só o SSE usa `?token=`, porque
o `EventSource` não manda header. No navegador, o token fica no `localStorage` do aparelho
até "trocar de acesso / sair" (rodapé do menu). **Quem decide é a API**: toda rota declara
a capacidade (`need(...)`), e uma rota sem declaração derruba o boot. A tela só esconde ou
trava o botão e mostra o motivo ("Seu acesso não permite …").

| papel | capacidades |
| --- | --- |
| **admin** | todas, inclusive `deploy` (Publicar, "marcar como no ar") e `acessos:gerenciar` (tela Acessos) |
| **operador** | todas menos `deploy` e `acessos:gerenciar`: criar trabalho, conversar com o assistente, validar, gerar pelo Mastra, promover, dry-run do Publicar |
| **validador** | `ver`, `lab:script` (gerar pelo script) e `feedback` |
| **leitura** | `ver` |
| **avulso** | capacidades escolhidas uma a uma: sempre `ver` e pelo menos mais uma; **nunca** `deploy` nem `acessos:gerenciar` (nem pela API) |

Capacidades: `ver`, `lab:script`, `lab:mastra`, `feedback`, `trabalhos:criar`,
`trabalhos:operar`, `qualidade:promover`, `regras:editar`, `anexos:enviar`,
`produtos:criar`, `deploy` e `acessos:gerenciar` (`server/access/caps.ts`).

- **Loopback de verdade** é um pedido de 127.0.0.1/::1 **sem** cabeçalho de proxy
  (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `Tailscale-User-*`). Sem token, ele vale
  como **operador** (`NXTAG_LOOPBACK_ROLE`, default `operador`; `none` exige token também
  na máquina). Publicar e gerenciar acessos pedem token admin **mesmo local**. Pedido do
  `tailscale serve` nunca conta como loopback.
- **Sem token fora do loopback**, a API responde 401 e a tela vai para **Entrar**. O mesmo
  vale para token inválido, revogado ("Acesso revogado por … em …") ou vencido. Um token
  revogado durante o uso derruba a pessoa para Entrar na próxima ação.
- `NXTAG_TOKEN` (legado) continua valendo como admin, identificado como acesso `env`.
- O assistente do trabalho chama a API com um token que fica só em memória e vale como
  **operador, nunca admin**, qualquer que seja o token de quem abriu a sessão.

**Primeiro admin** (o token aparece uma única vez):

```bash
pnpm nx run agentic-nxt-agents:access -- create --role admin --name "Gregio · notebook" --days 90
pnpm nx run agentic-nxt-agents:access -- list
pnpm nx run agentic-nxt-agents:access -- revoke <id>
```

Depois disso, tudo pela tela **Acessos** (só admin):

- **"+ novo acesso"**: nome, papel (ou avulso) e validade. O segredo aparece **uma vez**,
  com "copiar token" e um QR. O QR é de **uso único e vence em 10 minutos**: o link leva
  `#qr=<código>` no fragmento, que não vai ao servidor como URL, e nunca leva o token. O
  token copiado vale pela validade escolhida.
- **lista**: nome, papel, começo do token, quem criou, último uso, de onde (aparelho e IP)
  e validade. Os revogados aparecem esmaecidos.
- **revogar** pede confirmação, vale no pedido seguinte e não dá para desfazer.
- **Auditoria**: quando, quem (com o papel), o que aconteceu e de onde, com os filtros
  tudo, negados, publicações e acessos. Entram entrar, criar e revogar acesso, as escritas
  nos trabalhos, gerar no Lab, cada passo de uma publicação e toda tentativa negada (401
  com token e todo 403).

## Regras, Ciclo, anexos e produto novo

Plano `agentic-nxt-regras-e-templates`. Um **gerador** é um conjunto de regras e um script
próprios: iniciante, intermediário e avançado (cada um com o seu `-lesao`), Força para
Corredores e Corrida. A **fonte única** de um gerador é
`nxt-training-agents/skills/<skill ou gerador>/rules.json` (zod `ProductRulesSchema`).
Sem ela (ou com ela inválida), a referência é o **script**, que é o que gera o treino.
As **cópias** são skill, script, lesão, catálogo de vídeos, validador e n8n. Cada regra
tem um **selo** por cópia: ✓ igual, ✕ diferente, — ausente. O mapa de cópias por
gerador está no `knowledge/operator.md`. **Ausente e "não se aplica" são sempre `—`**,
em todo o app.

### Telas

- **Produto → "Regras"** (`/products/:id?tab=regras&gen=<gerador>`): uma página por
  gerador, com Tiers, Exercícios curados, Splits, Periodização, Restrições e, quando o
  gerador tiver, Lesões (Corrida: Métodos e Templates; semanas "conforme a data da
  prova").
  - O aviso diz de onde vêm as regras: da fonte única ou "ainda sem fonte única:
    mostrando o script, que é o que gera o treino", com **consolidar regras**.
  - Cada linha mostra os selos das cópias que se aplicam a ela. A célula divergente da
    periodização mostra o valor da cópia ("script: 4"). Nome fora da lista curada é
    divergência, nunca sinônimo.
  - **só divergências** filtra cada seção. A seção sem divergência mostra "nenhuma
    divergência".
  - **abrir trabalho para alinhar** fica em cada regra divergente.
- **Mudar regras** (`/products/:id/rules/edit?gen=<gerador>`): monta a mudança e abre um
  trabalho `regras`. O app **nunca salva direto**.
  - Dá para adicionar pelo catálogo do app (cada sugestão diz se tem vídeo; o que já está
    na lista aparece como "já está"; sem vídeo, o aviso é "sem vídeo no card"), remover,
    trocar o tier e editar uma célula da periodização.
  - O servidor valida cada item contra a main e recusa com o motivo: nome fora do
    catálogo, tier que não existe ou semana além do ciclo do gerador.
  - O resumo mostra antes → depois, as cópias (repo e arquivo) e o selo "ainda não está
    no ar".
  - No trabalho aparecem o checklist de cópias e a aba Regras (no ar × trabalho). O passo
    só vai para "Sua validação" com o `rules-parity` do worktree verde para os geradores
    tocados.
- **Anexos** em "pedir ajuste", "mudar regras" e "novo produto": xlsx, csv, pdf, imagem,
  md e txt, até 10 MB cada e 10 por pedido.
  - O xlsx passa pelo leitor seguro e é recusado com o motivo se estiver corrompido ou
    tiver entidade ou macro.
  - Os anexos ficam em `NXTAG_DATA_DIR/works/<id>/attachments/`, nunca num repo, e
    aparecem no detalhe do trabalho.
  - Em "mudar regras" com anexos, o assistente **propõe** item a item, com a origem (qual
    anexo, o pedido ou as regras atuais). Ele pergunta o que não entendeu, e nada é
    aplicado antes de você aceitar.
- **Novo produto** (`/products/new`, botão "🆕 novo produto" no Início): parte do prompt,
  de anexos ou dos dois.
  1. Rascunho (sem worktree e fora das listas).
  2. O que o assistente reconheceu em cada anexo.
  3. Nome, slug, modalidade e família base.
  4. Revisão das regras propostas. As lacunas ficam em `—` com a pergunta, nunca
     preenchidas por suposição.
  5. **aceitar** abre o trabalho `novo-produto`, com worktrees nos 3 repos e a fonte única
     no worktree do `agents`. O produto aparece no Início como **em andamento**, nunca
     "no ar".
- **Lab**: as semanas, os dias por semana e as durações vêm da regra do gerador.
  - Semanas: S1–S6 no iniciante e no avançado e S1–S5 no intermediário. Força p/
    Corredores tem ciclo em faixa e só 2 ou 3 dias. Na Corrida, as semanas saem da data
    da prova.
  - Semana fora do ciclo é recusada com o motivo (400), por qualquer caminho.
  - **ciclo completo** gera de S1 até a última semana com a mesma seed e as mesmas
    respostas.
  - O custo aparece antes de gerar: script = 0; Mastra pela faixa dos runs reais (mínimo
    – mediana – máximo, × semanas) ou "sem histórico".
  - "gerar todos" (Produto → Testar e comparar) roda por semana ou pelo ciclo.
- **Ciclo** (`/cycles/:id`, menu "⟳ Ciclo S1…SN") mostra:
  - a linha do tempo com a fase de cada semana e o deload destacado, só quando o produto
    tem deload;
  - a seed (a mesma em todas), a origem, a duração e o custo real;
  - as validações do ciclo (fases, deload reduz volume, exercícios mantidos, semana
    vazia), com a evidência e as semanas afetadas;
  - a progressão por exercício, com a célula fora da periodização marcada;
  - os cards do app por semana e dia;
  - "no ar × trabalho" do ciclo inteiro.
- **Checagens técnicas** (`/sync`) ganham dois checks:
  - `rules-parity`: por gerador, iguais, divergentes e ausentes em cada cópia contra a
    fonte única (ou o script), mais script × skill e os nomes fora da lista curada;
  - `cycle-weeks`: semanas da regra × script × Mastra × n8n lado a lado, e o bug "acima
    do limite a semana não volta para a S1".

  Os dois têm "abrir trabalho de sync".

### Rotas novas

| rota | capacidade | o que faz |
| --- | --- | --- |
| `GET /api/products/:id/rules?generator=&root=main\|<workId>` | `ver` | regras do gerador com os selos (o `root` lê os worktrees de um trabalho) |
| `POST /api/products/:id/rules/preview` | `regras:editar` | resumo do change-set, recusas com o motivo e as cópias que serão tocadas (não grava nada) |
| `POST /api/products/:id/rules/works` | `regras:editar` + `trabalhos:criar` | abre o trabalho `regras` com a mudança e o motivo (400 se algum item foi recusado) |
| `POST /api/products/:id/rules/consolidate` | `regras:editar` + `trabalhos:criar` | trabalho para criar a fonte única a partir do script, com cada divergência para decidir |
| `POST /api/products/:id/rules/align` | `regras:editar` + `trabalhos:criar` | trabalho para alinhar uma regra divergente |
| `GET /api/works/:id/rules-diff` | `ver` | no ar × worktree, regra a regra |
| `GET /api/catalog/exercises` | `ver` | catálogo de exercícios do app (com ou sem vídeo), para o autocomplete |
| `POST /api/attachments` · `DELETE /api/attachments/:id` | `anexos:enviar` | sobe um anexo para o staging (multipart; 413/415/400 com a mensagem) · apaga do staging |
| `POST /api/works/:id/proposal` | `trabalhos:operar` | o assistente manda a proposta item a item (`{ items: [{ change, from }], questions }`) |
| `POST /api/works/:id/proposal/accept` · `…/proposal/revise` | `regras:editar` · `trabalhos:operar` | aceitar (vira o change-set do trabalho) · pedir correções |
| `POST /api/products/drafts` · `GET /api/products/drafts/:id` | `produtos:criar` · `ver` | rascunho do produto novo (texto e/ou anexos) |
| `POST /api/products/drafts/:id/recognized` · `…/rules` | `trabalhos:operar` | o assistente diz o que reconheceu por anexo · manda as regras propostas e as lacunas |
| `POST /api/products/drafts/:id/revise` · `…/accept` | `produtos:criar` | pedir correções · aceitar (trabalho `novo-produto` com worktrees nos 3 repos) |
| `GET /api/cycles?product=&workId=` · `GET /api/cycles/:id` | `ver` | ciclos gerados · a tela Ciclo (semanas, validações, progressão, no ar × trabalho) |

O `POST /api/lab/runs` aceita `batch.cycle: true` (ciclo completo) e recusa semana, dias
ou duração fora da regra do gerador.

### Capacidades

`regras:editar` (mudar regras, consolidar, alinhar, aceitar a proposta), `anexos:enviar`
(anexar) e `produtos:criar` (novo produto) vêm do `@agentic-os/access` (ver
[Acessos e papéis](#acessos-e-papéis)). Ver regras, ciclos e checagens só exige `ver`.
Sem a capacidade, o botão fica desabilitado com "Seu acesso não permite …", e a API
responde 403 sem efeito. Sem `anexos:enviar`, o texto do pedido continua enviável: só
anexar fica travado.

## Usar pelo celular (Tailscale)

Só pela tailnet, com o HTTPS do Tailscale, e a API continua escutando em loopback. Nunca
exponha na internet pública.

1. **Suba o app num pane do herdr** (fica vivo):

   ```bash
   PANE=$(herdr pane split "$HERDR_PANE_ID" --direction down --no-focus | jq -r '.result.pane.pane_id')
   herdr pane run "$PANE" "NX_TUI=false pnpm nx start agentic-nxt-agents --outputStyle=static"
   herdr pane wait-output --regex "agentic-nxt-agents em" --timeout 180000 "$PANE"
   ```

2. **Publique na tailnet** (uma vez; `--bg` deixa configurado, inclusive depois de reiniciar):

   ```bash
   tailscale serve --bg --https=443 http://127.0.0.1:4748
   ```

   Dá `https://<máquina>.<tailnet>.ts.net` (precisa do MagicDNS e de HTTPS ligados na
   tailnet). Para conferir: `tailscale serve status`; para desfazer: `tailscale serve --https=443 off`.
   O `tailscale serve` encaminha de 127.0.0.1 com headers de proxy (`X-Forwarded-For`,
   `Tailscale-User-*`): esses pedidos **nunca** contam como loopback, então todo aparelho
   precisa de token.

3. **Veja as URLs e o QR** no terminal:

   ```bash
   NX_TUI=false pnpm nx run agentic-nxt-agents:remote-info --outputStyle=static
   ```

   Imprime a URL MagicDNS (HTTPS), o IP do Tailscale, o comando acima e um QR com a URL.
   O QR **não leva token** — é só o endereço.

4. **Crie um token para o aparelho**: na tela Acessos (o QR de lá é de uso único, vale
   10 minutos e já entra com o acesso), ou no terminal:

   ```bash
   pnpm nx run agentic-nxt-agents:access -- create --role validador --name "Fulano · celular" --days 30
   ```

5. **No celular**, com o app do Tailscale ligado: leia o QR do passo 3 (ou digite a URL) e
   cole o token na tela Entrar — ou leia o QR da tela Acessos. O token fica no aparelho
   até "trocar de acesso / sair".

Alternativa sem HTTPS: `NXTAG_HOST=tailscale` faz a API escutar direto no IP do
Tailscale (`http://<ip-tailscale>:4748`, só com pelo menos um token cadastrado). Prefira o
`tailscale serve`.

Gates: `pnpm nx run-many -t typecheck,test,lint`, `pnpm nx build agentic-nxt-agents-web` e
`pnpm nx e2e agentic-nxt-agents` (ver [e2e](#e2e)).

### Envs `NXTAG_*`

Lidas só em `server/boot/config.ts` (as libs recebem tudo no boot). O `.env` da raiz é do
jarvis: para usar um arquivo, aponte `NXTAG_ENV_FILE` (relativo à raiz do repo); o que já
está no shell vence o arquivo. Lista comentada em `.env.example` (seção agentic-nxt-agents).

| env | default | para quê |
| --- | --- | --- |
| `NXTAG_PORT` / `NXTAG_HOST` | `4748` / `127.0.0.1` | API; `tailscale` = IP do Tailscale; fora do loopback só sobe com pelo menos um token cadastrado (ou `NXTAG_TOKEN`) |
| `NXTAG_TOKEN` | — | token legado: vale como admin (acesso `env`) |
| `NXTAG_LOOPBACK_ROLE` | `operador` | papel do loopback de verdade sem token (`admin`, `operador`, `validador`, `leitura` ou `none`) |
| `NXTAG_DEPLOY` | — | `1` liga o Publicar (ver [Publicar](#publicar)); qualquer outro valor = desligado |
| `MASTRA_SSH_HOST` | `nxtapp-vps` | host SSH da VPS nas receitas do Mastra/Skills |
| `NXTAG_DATA_DIR` | `~/.local/state/agentic-nxt-agents` | trabalhos, runs (`runs/<id>.json`), feedback, sessões, procs |
| `NXTAG_APP_REPO` / `NXTAG_MASTRA_REPO` / `NXTAG_AGENTS_REPO` | `<NXTAG_CODE_DIR>/<repo>` | mains "no ar" |
| `NXTAG_CODE_DIR` / `NXTAG_WORKTREES_DIR` | `~/code` / `~/code/worktrees` | base dos repos e dos worktrees |
| `NXTAG_KB_VAULT` | `nxt` | vault onde cada trabalho vira plano `kb dev` |
| `NXTAG_KB_CONFIG` / `NXTAG_KB_STATE_DIR` | `~/.config/kb/config.json` / `~/.local/state/kb` | harness `kb` |
| `NXTAG_OPERATOR` | usuário do SO | quem valida (vai para "Pronto para produção") |
| `NXTAG_PERMISSION_MODE` | `auto` | permissões do assistente: `auto` (um classificador decide sem perguntar), `acceptEdits`, `default` (pede tudo) ou `bypassPermissions`; o guard de deploy vale em todos |
| `NXTAG_MAX_RUNNING` / `NXTAG_CLAUDE_BIN` | `2` / `which claude` | sessões do operador (Claude Agent SDK) |
| `NXTAG_MAX_PROCS` / `NXTAG_NX_TIMEOUT_MS` / `NXTAG_ACTIVITY_STALE_HOURS` | `8` / `30000` / `6` | processos gerenciados (Mastra local, previews), `nx graph`, atividade |
| `NXTAG_WEB_PORT` / `NXTAG_API_PORT` | `5178` / `4748` | portas do Vite e do proxy (o preview por worktree usa as mesmas) |
| `NXTAG_WEB_DIST` | `apps/agentic-nxt-agents/web/dist` | web buildado que a API serve na mesma porta (relativo à raiz do repo) |
| `NXTAG_PREVIEW_BASE` | — | só no Vite de preview (posto pela API): `base` `/preview/<id>/`, sem HMR |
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

## Publicar

Um **admin** publica, pela tela, um trabalho em "Pronto p/ produção" (`/works/<id>/publicar`).
Quem executa é o **servidor**, por **receita fixa** (`server/deploy/recipes.ts`): argv sem
shell, a mesma lista sempre para aquele repo. O assistente nunca publica, porque o guard
de deploy acima continua igual. Decisão registrada na ADR "Deploy pelo agentic-nxt-agents
só por humano admin, via receita fixa".

| receita | repo | passos de produção | rollback |
| --- | --- | --- | --- |
| Mastra | nxtapp-vps | `make deploy-mastra` | `make deploy-mastra-rollback TAG=<tag que estava no ar>` |
| Skills | nxtapp-vps | `make sync-vps` → `make seed-skills-prod` | não tem (desfazer é manual) |
| Agents | nxt-training-agents | `git push origin main` (GitHub `guilhermegregio/nxt-training-agents`) | não tem |
| App | nxt-app-workout | `git push origin main` (o GitHub Actions publica no Fly.io) | não tem |
| só merge | nxtapp-vps fora de Mastra/Skills | — | — |

Toda receita começa conferindo a main limpa e juntando a branch do trabalho com
`git merge --ff-only`; Agents e App conferem antes que a main local está igual à de
origem. As receitas rodam nesta ordem: Agents, depois Mastra e Skills, e o App por último.
Trabalho com `agents` nos repos ganha a receita Agents. Depois de publicar, a tela avisa
que as skills só valem em produção depois de empacotar (`scripts/package-skills.sh` →
`dist/`), copiar para `nxtapp-vps/specs/` e publicar a receita Skills, e oferece "abrir
trabalho de sincronização" (um trabalho `sync` no nxtapp-vps com esse contexto). Ficam
**fora** de qualquer receita `supabase db push`, `make sync-vps-env`, os alvos que só
rodam dentro da VPS e o deploy de workflows do n8n.

- **Desligado por padrão.** Sem `NXTAG_DEPLOY=1`, "publicar…" aparece travado com
  "publicar está desligado neste servidor" e a API responde 403 com a mesma frase. O
  roteiro de merge e deploy para executar por fora continua na tela.
- **Dry-run** (admin e operador) mostra os comandos exatos, onde cada um roda e as
  checagens: main limpa, merge possível, servidor alcançável e a tag do Mastra no ar.
  Não altera repo, servidor nem banco. Validador e leitura só veem a receita.
- **Confirmar**: "publicar <produto> agora" só habilita quando você digita exatamente o
  nome do produto, e a API recusa um nome diferente. Receita sem rollback avisa antes que
  desfazer será manual.
- **Log ao vivo** (SSE) com o comando, a saída e um ✓ por passo. No fim aparece
  "<produto> está no ar" e o trabalho vai para "No ar". Um passo que falha para tudo: o
  trabalho fica em "Pronto p/ produção" e, se a receita tiver rollback, aparece
  "desfazer (rollback)", que roda na ordem inversa dos repos.
- **Uma publicação por vez** no servidor. Cada passo entra na auditoria com quem, de onde,
  o trabalho, o resultado e o tempo total.
- `MASTRA_SSH_HOST` (default `nxtapp-vps`) é o host do SSH das checagens e da tag do
  Mastra. Push e deploy usam as credenciais da conta que roda o app.
- "Marcar como no ar" à mão (depois de mergear por fora) também é só para admin.

## e2e

```bash
NX_TUI=false pnpm nx e2e agentic-nxt-agents --outputStyle=static
```

Playwright com o Chromium do nixpkgs: o target exporta `PLAYWRIGHT_BROWSERS_PATH` de
`nix build nixpkgs#playwright-driver.browsers` (se já não estiver no env) — a versão de
`@playwright/test` fica fixada na do `playwright-driver` do nixpkgs. Sobe sozinho **dois
servidores** (`e2e/server.ts`) e roda **três projetos** (`e2e/playwright.config.ts`, portas
e pastas em `e2e/env.ts`):

| projeto | viewport | servidor | specs |
| --- | --- | --- | --- |
| `desktop` | 1600×1000 | API sem controle de acesso em 4767 + Vite do web em 5187 | `flow`, `cards`, `rules` |
| `acesso` | 1600×1000 | **origem única** em 4768: `vite build` do web + API servindo o `web/dist`, com tokens, auditoria e `NXTAG_DEPLOY=1` | `access`, `rules-access` |
| `mobile` | 390×844 (touch, 1×) | o mesmo da origem única | `mobile` |

Nos projetos `acesso` e `mobile`, todo pedido do navegador leva os cabeçalhos do
`tailscale serve` (`X-Forwarded-For`, `Tailscale-User-Login`). Por isso nunca é loopback
e precisa de token, como um celular pela tailnet. As chamadas "da própria máquina" no spec
usam o `fetch` do Node, porque os contextos do Playwright herdam esses cabeçalhos. Rodar
um projeto só: `pnpm nx e2e agentic-nxt-agents -- --project=mobile`. Com
`NXTAG_E2E_SKIP_BUILD=1` o `web/dist` que já existe é reaproveitado.

- `e2e/server.ts`: o app real com todas as features, mas sobre um **sandbox**
  (`~/code/.scratchpad/agentic-nxt-agents-e2e`, `NXTAG_E2E_DIR`; o servidor com acesso
  usa `…-e2e-acesso`). O `app` é a fixture do `nxt-domain` (com a preferência
  desencontrada de Força para Corredores). O `mastra` e o `agents` são `git clone --shared`
  das mains reais (sem remoto), com os `node_modules` do Mastra linkados. A sessão do
  operador é falsa (sem Claude): ela tenta deploy e escrita na main, e o guard real nega.
  O kb é falso, em memória, e `POST /api/__e2e/works/:id/operate` faz o papel do operador
  (commit no worktree + plano com a task em review). `POST /api/__e2e/plant-rules` planta
  nas "mains" do sandbox (nunca nas reais) a fonte única do avançado (com um nome fora
  da lista curada num split), o script do avançado com 4 séries no tier B da S4 (a
  divergência "script: 4") e um exercício sem vídeo no catálogo. O server também semeia
  um ciclo de 1 semana com o run fixo dos cards. Com `NXTAG_E2E_ACCESS=1`, o acesso
  é instalado como no boot real (`createAccess`), e `NXTAG_E2E_WEB_DIST` serve o web na
  mesma porta. **O Publicar usa sempre receitas falsas** (`fakeRecipes`): main limpa e
  `git merge --ff-only` na "main" do sandbox, tag e "deploy" por `echo`/`node -e`. Qualquer
  passo que não seja `git` local, `echo` ou `node -e` derruba o boot. Nenhuma receita real
  roda no e2e.
- `e2e/flow.spec.ts`: pedir ajuste → trabalho → guard → worktrees → no ar × trabalho
  (piorou + pedir correção) → cards → feedback → enviar ao agent → rerun do topo
  comparando → validar → "Pronto para produção" → pareamento das perguntas → checagens.
  No fim, confere que as mains reais (`git status`, HEAD, branch, worktrees) não mudaram.
  Os selects do Lab são escolhidos só depois de a rede assentar, e o teste confere que
  eles seguram o valor. Antes, o efeito que reaplica gerador e versão podia cair logo
  depois do `selectOption` com a máquina carregada.
- `e2e/cards.spec.ts`: o card de um `parsed_data` fixo
  (`web/src/features/run/fixtures/advanced-w1.json`) na tela Run × na rota de preview
  isolada (a do iframe de worktree) × a baseline `e2e/baseline/`, com `pixelmatch`
  (tolerância `NXTAG_E2E_PIXEL_TOLERANCE`, default 0,2%; a medida sai no log). Mudou o
  card de propósito no app? Regrave com `NXTAG_E2E_UPDATE_BASELINE=1`. O card da tela
  **Ciclo** (o ciclo semeado, com o mesmo run) é comparado com o do Run e com a mesma
  baseline. A comparação com o
  white-label rodando local não está na suíte: exige Supabase + login + uma linha de
  `microcycle` com o mesmo `parsed_data`.
- `e2e/access.spec.ts`: o spec começa com 401 sem token e a tela indo para Entrar. Depois:
  primeiro admin pela CLI, entrar colando o token (e continuar dentro ao recarregar),
  token inválido e vencido, Acessos (criar com papel pela tela, segredo uma vez, QR de uso
  único, avulso travado também na API). Em seguida, os 4 papéis vendo e não vendo os
  botões, o 403 da API auditado como negado e o Publicar com a receita falsa (dry-run sem
  mudar nada → confirmação pelo nome → log → "No ar" → desfazer → auditoria). Fecha com
  Publicar desligado no outro servidor, revogar (quem está usando cai para Entrar) e sair.
- `e2e/rules.spec.ts`: a "main" do sandbox só muda no `beforeAll` (o plantio). O spec
  passa por:
  - Regras do avançado: fonte única, "script: 4" na S4 com os selos da linha e o nome
    fora da lista curada;
  - "só divergências";
  - cada gerador com as próprias regras (6/5/6 semanas, Lesões só no `-lesao`, Força p/
    Corredores com 2 ou 3 dias, Corrida pela data da prova);
  - consolidar e alinhar abrindo trabalho;
  - mudar regras do intermediário: sem vídeo, nome fora da lista, S6 e tier inexistente
    recusados, resumo "ainda não está no ar" e trabalho;
  - anexos: planilha e foto aceitas; > 10 MB, xlsx com entidade, tipo não aceito e o 11º
    recusados; os anexos no trabalho;
  - produto novo só por prompt, com lacuna `—`, até "em andamento" no Início;
  - Lab: 2 e 3 dias, custo 0, "sem histórico" e a S6 recusada;
  - ciclo completo do intermediário (S1…S5, deload destacado, validações);
  - símbolo único: nenhum `!` ou `·` como ausente em Regras, Lab, Ciclo, Trabalhos e
    Perguntas;
  - `rules-parity` e `cycle-weeks`, com "abrir trabalho de sync".

  Depois de cada fluxo, confere a main do sandbox. No fim, confere as mains reais.
- `e2e/rules-access.spec.ts` (servidor com acesso), dois casos:
  - token de leitura: Regras com selos e o Ciclo com validações, nenhuma ação de escrita
    habilitada e a API respondendo 403 sem criar trabalho;
  - token com `trabalhos:criar` sem `anexos:enviar`: o pedido de ajuste envia o texto e
    anexar fica desabilitado com o motivo.
- `e2e/mobile.spec.ts` (390×844, token admin pela tailnet): barra inferior e gaveta com o
  selo, Produto e pareamento em cartões, Run (cards visíveis na largura do aparelho e
  iguais ao preview isolado com 0 px de diferença, validação e feedback em abas), Trabalhos
  e Trabalho (conversa em tela cheia, ao vivo, sem token na barra), Testar em uma coluna,
  Qualidade, Sync, Acessos e Publicar. Todas as telas são checadas sem rolagem horizontal,
  com alvos de toque de pelo menos 44 px e sem nenhum pedido fora da origem única.

Resultados, traces e os PNGs dos cards em `~/code/.scratchpad/agentic-nxt-agents-e2e-results`
(`NXTAG_E2E_OUTPUT`).
