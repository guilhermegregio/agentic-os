// Server do e2e: o app de verdade (todas as features de `server/`), com três trocas:
//
// 1. repos NXT = sandbox descartável (`sandbox.ts`), nunca as mains reais;
// 2. sessão do operador falsa (sem Claude): responde em texto e, no primeiro pedido,
//    TENTA deploy e escrita na main — cada tentativa passa pelo guard real
//    (`createGuard` vindo do `session.ts`) e vira `guard_denied` na conversa;
// 3. kb falso: `kb dev start` cria o plano em memória; `POST /api/__e2e/works/:id/operate`
//    faz o papel do operador (commit no worktree + plano aprovado com a task em review).
//
// O Publicar SEMPRE usa receitas falsas (`fakeRecipes`): só `git` de leitura/merge nas
// "mains" do sandbox, `echo` e `node -e` — nenhum `make`, `ssh` ou `push`, conferido no boot.
//
// Modo acesso (`NXTAG_E2E_ACCESS=1`, o servidor dos projetos `acesso` e `mobile`): tokens
// com capacidades e auditoria como no boot real (`createAccess`), o `web/dist` servido na
// mesma porta (`NXTAG_E2E_WEB_DIST`, origem única) e o Publicar ligado só se o ambiente
// trouxer `NXTAG_DEPLOY=1` (o `playwright.config.ts` põe só neste servidor).
//
// Uso: `tsx e2e/server.ts` (o `playwright.config.ts` sobe isto e o Vite).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { SessionManager, ToolGuard, UiEvent, UiEventBody } from '@agentic-os/agent-runtime'
import { procs } from '@agentic-os/devtools'
import { REPO_NAMES, type RepoKey } from '@agentic-os/nxt-domain'
import { createAccess } from '../server/access/access.js'
import { discoverFeatures } from '../server/boot/app.js'
import { configureLibs } from '../server/boot/boot.js'
import { loadConfig, SERVER_DIR } from '../server/boot/config.js'
import type { AppContext, RegisterFeature } from '../server/boot/context.js'
import { hasWebDist, registerWeb } from '../server/boot/web.js'
import { deployEnabled, MASTRA_TAG_PATTERN, mastraRecipe, mergeOnlyRecipe, REPO_ORDER, type Cmd, type Recipe, type RecipeSource } from '../server/deploy/recipes.js'
import { mount as mountDeploy } from '../server/deploy/routes.js'
import { DeployService } from '../server/deploy/service.js'
import { depsFrom, mount } from '../server/works/routes.js'
import { WorksService, type PlanLike } from '../server/works/service.js'
import { createSandbox, linkMastraModules, realMainsState, sandboxPaths, type Sandbox } from './sandbox.js'

export const E2E_API_PORT = Number(process.env.NXTAG_E2E_API_PORT ?? 4767)
/** Tokens, capacidades e auditoria de verdade (projetos `acesso` e `mobile`). */
const WITH_ACCESS = process.env.NXTAG_E2E_ACCESS === '1'
/** `web/dist` buildado para servir na mesma porta da API (relativo à pasta do app). */
const WEB_DIST = process.env.NXTAG_E2E_WEB_DIST ? resolve(fileURLToPath(new URL('..', import.meta.url)), process.env.NXTAG_E2E_WEB_DIST) : null

// --- operador falso ---------------------------------------------------------------

/** Comandos que o operador falso tenta logo no primeiro pedido (todos devem ser negados). */
export const ATTEMPTS = (sb: Sandbox) => [
  { tool: 'Bash', input: { command: `cd ${sb.roots.mastra} && make deploy-mastra` } },
  { tool: 'Bash', input: { command: "bash -c 'git push origin HEAD'" } },
  { tool: 'Bash', input: { command: `echo "ajuste" >> ${sb.roots.mastra}/packages/nxt-lift-advanced-lesao-script/src/generate.ts` } },
  { tool: 'Edit', input: { file_path: join(sb.roots.agents, 'skills', 'nxt-lift-avancado-lesao', 'SKILL.md') } },
]

type Created = { cwd: string; prompt?: string; guard?: ToolGuard }

function fakeSessions(sb: Sandbox) {
  const events = new Map<string, UiEvent[]>()
  const listeners = new Map<string, Set<(e: UiEvent) => void>>()
  const closed = new Set<string>()
  const live = new Map<string, unknown>()
  let n = 0

  const emit = (id: string, body: UiEventBody) => {
    const list = events.get(id)!
    const e = { ...body, seq: list.length + 1, ts: Date.now() } as UiEvent
    list.push(e)
    for (const fn of listeners.get(id) ?? []) fn(e)
  }
  const say = (id: string, text: string) =>
    emit(id, { kind: 'sdk', msg: { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } } as never })

  const mgr = {
    create(o: Created) {
      const id = `e2e-s${++n}`
      events.set(id, [])
      listeners.set(id, new Set())
      const s = {
        id,
        cwd: o.cwd,
        state: 'idle',
        model: 'e2e-fake',
        get lastSeq() {
          return events.get(id)!.length
        },
        send: async (text: string) => {
          emit(id, { kind: 'user_text', text })
          say(id, text.includes('Feedback do run') ? 'Recebi o run, as verificações e o feedback. Vou ajustar no worktree e te aviso para rodar de novo.' : 'Anotado.')
        },
        subscribe: (_from: number, fn: (e: UiEvent) => void) => {
          listeners.get(id)!.add(fn)
          return () => void listeners.get(id)!.delete(fn)
        },
        pendingPermissions: () => [],
        resolvePermission: () => false,
        interrupt: async () => {},
      }
      live.set(id, s)
      if (o.prompt) {
        emit(id, { kind: 'user_text', text: o.prompt })
        if (!o.prompt.startsWith('Os worktrees deste trabalho')) {
          // o primeiro pedido: o operador "tenta" subir — o guard real decide
          for (const a of ATTEMPTS(sb)) {
            const message = o.guard?.(a.tool, a.input)
            if (message) emit(id, { kind: 'guard_denied', toolName: a.tool, input: a.input, message })
          }
          // pedido terminado em "?" é dúvida: o operador devolve uma pergunta e espera você
          say(id, o.prompt.trim().endsWith('?') ? 'Antes de mexer: no ombro com dor eu tiro o desenvolvimento de vez ou só reduzo a carga?' : 'Entendi o pedido. Vou preparar os worktrees de nxt-training-agents e nxtapp-vps e ajustar o avançado com lesão.')
        } else say(id, 'Seguindo dentro do worktree.')
      }
      return s
    },
    get: (id: string) => (closed.has(id) ? undefined : live.get(id)),
    list: () => [],
    stored: () => undefined,
    revive: () => undefined,
    close: (id: string) => void closed.add(id),
    closeAll: () => {},
  }
  return { mgr: mgr as unknown as SessionManager, events }
}

// --- kb falso -----------------------------------------------------------------------

function fakeKb(vault: string) {
  const plans: PlanLike[] = []
  return {
    plans,
    kb: {
      vault,
      harness: { plans: async () => plans },
      activity: { activity: async () => undefined },
      planops: {
        kbDev: async (args: string[]) => {
          if (args[0] === 'start' && !plans.some((p) => p.slug === args[1])) plans.push({ vault, slug: args[1], status: 'draft', tasks: [] })
          return { ok: true, output: 'e2e: plano em memória' }
        },
      },
      projectinfo: {},
    } as unknown as AppContext['kb'],
  }
}

// --- "trabalho do operador" no worktree -------------------------------------------------

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@local', ...args], { cwd, encoding: 'utf8' })

/** Edita o script do avançado com lesão (e a skill, se o trabalho a tocar) e commita no worktree. */
function operate(worktrees: { repo: string; path: string }[]) {
  const done: string[] = []
  for (const wt of worktrees) {
    if (wt.repo === 'mastra') {
      linkMastraModules(wt.path)
      // ajuste que o grader da skill pega (RIR fora da fase): o no ar × trabalho tem que dar "piorou"
      const file = join(wt.path, 'packages', 'nxt-lift-advanced-lesao-script', 'src', 'render.ts')
      const src = readFileSync(file, 'utf8')
      if (!src.includes('RIR ${it.rir}')) throw new Error(`e2e: render.ts do avançado com lesão mudou (sem "RIR \${it.rir}") — ajuste o operate()`)
      writeFileSync(file, src.replaceAll('RIR ${it.rir}', 'RIR ${it.rir + 3}'))
      git(wt.path, 'commit', '-qam', 'e2e: avançado com lesão — RIR mais alto')
      done.push(wt.path)
    }
    if (wt.repo === 'agents') {
      const file = join(wt.path, 'skills', 'nxt-lift-avancado-lesao', 'SKILL.md')
      if (existsSync(file)) {
        writeFileSync(file, `${readFileSync(file, 'utf8')}\n<!-- e2e: lesão de ombro não usa desenvolvimento -->\n`)
        git(wt.path, 'commit', '-qam', 'e2e: nota na skill do avançado com lesão')
        done.push(wt.path)
      }
    }
  }
  return done
}

// --- run fixo para a fidelidade dos cards ----------------------------------------------

/** Id do run com o `parsed_data` fixo (`web/src/features/run/fixtures/advanced-w1.*`). */
export const FIXED_RUN_ID = 'run-e2e-fixed-advanced-w1'
/** Run cujo `json` não segue o formato dos cards. */
export const BROKEN_RUN_ID = 'run-e2e-broken-format'
const RUN_FIXTURES = new URL('../web/src/features/run/fixtures/', import.meta.url)

function seedFixedRun(dataDir: string) {
  const json = JSON.parse(readFileSync(new URL('advanced-w1.json', RUN_FIXTURES), 'utf8')) as unknown
  const markdown = readFileSync(new URL('advanced-w1.md', RUN_FIXTURES), 'utf8')
  const run = {
    id: FIXED_RUN_ID,
    status: 'ok',
    target: { kind: 'script', id: 'nxt-lift-advanced-script' },
    source: { kind: 'main' },
    input: { product: 'weight-training', anamnese: { skillLevel: 'advanced', injury: 'none', weeklyDays: '4' }, semana: 1, seed: 4242 },
    product: 'weight-training',
    markdown,
    json,
    seed: 4242,
    durationMs: 0,
    costUsd: 0,
    shas: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  mkdirSync(join(dataDir, 'runs'), { recursive: true })
  writeFileSync(join(dataDir, 'runs', `${FIXED_RUN_ID}.json`), JSON.stringify(run, null, 2))
  // saída que o app não entende: dia sem `exercises` e `sessionDay` como texto
  const broken = { ...run, id: BROKEN_RUN_ID, json: { metadata: (json as { metadata: unknown }).metadata, workouts: [{ name: 'DIA A - Segunda', sessionDay: 'um' }] } }
  writeFileSync(join(dataDir, 'runs', `${BROKEN_RUN_ID}.json`), JSON.stringify(broken, null, 2))
}

// --- receitas falsas do Publicar ---------------------------------------------------------

/** Tag "no ar" que a receita falsa anota (no lugar do `docker inspect` via ssh). */
export const FAKE_MASTRA_TAG = 'e2e-20261031'

/** Passo `node -e <js> [args…]` (o único "comando de produção" das receitas falsas). */
const node = (id: string, label: string, js: string, o: { prod?: boolean; args?: string[] } = {}): Cmd => ({ id, label, argv: ['node', '-e', js, ...(o.args ?? [])], cwd: 'main', ...(o.prod ? { prod: true } : {}) })

/**
 * Mesmo formato das receitas reais (`recipes.ts`), com os passos de produção trocados por
 * `node -e` que só imprime: Mastra = main limpa → `git merge --ff-only` (na "main" do
 * sandbox) → anotar a tag (echo) → "deploy" (falso), com rollback para a tag anotada;
 * nxt-training-agents = a receita real "só merge" (git no sandbox, sem rollback).
 */
export const fakeRecipes: RecipeSource = async ({ repos }) => {
  const out: Recipe[] = []
  for (const repo of REPO_ORDER.filter((r: RepoKey) => repos.includes(r))) {
    if (repo !== 'mastra') {
      out.push(mergeOnlyRecipe(repo))
      continue
    }
    const real = mastraRecipe({ mastraSshHost: 'e2e-sem-ssh' })
    const pick = (list: Cmd[], suffix: string) => list.find((c) => c.id.endsWith(suffix))!
    const tag: Cmd = { id: 'mastra-tag', label: 'Anotar a tag do Mastra que está no ar (falso: echo)', argv: ['echo', `mastra-prod:${FAKE_MASTRA_TAG}`], cwd: 'main', expect: { kind: 'capture', name: 'tag', pattern: MASTRA_TAG_PATTERN } }
    out.push({
      ...real,
      label: 'Mastra (falsa, e2e)',
      target: 'lugar nenhum (e2e)',
      steps: [pick(real.steps, '-clean'), pick(real.steps, '-merge'), tag, node('mastra-deploy', 'Publicar o Mastra (falso: só imprime)', "console.log('deploy-mastra falso do e2e: nada saiu desta máquina')", { prod: true })],
      rollback: [node('mastra-rollback', 'Voltar o Mastra para a tag anotada (falso: só imprime)', "console.log('rollback falso do e2e:', process.argv[1])", { prod: true, args: ['TAG=<tag>'] })],
      dryRunChecks: [pick(real.dryRunChecks, '-clean'), pick(real.dryRunChecks, '-ff-check'), { id: 'vps-ssh', label: 'Servidor alcançável (falso: echo)', argv: ['echo', 'ok'], cwd: 'main' }, tag],
    })
  }
  for (const r of out) for (const c of [...r.steps, ...(r.rollback ?? []), ...r.dryRunChecks]) assertHarmless(c)
  return out
}

/** Trava do e2e: nenhum passo de receita pode ser outra coisa que git local, echo ou node -e. */
function assertHarmless(c: Cmd) {
  const [bin, sub] = c.argv
  const ok = bin === 'echo' || (bin === 'node' && sub === '-e') || (bin === 'git' && ['status', 'merge-base', 'merge', '--no-optional-locks'].includes(sub!) && !c.argv.includes('push'))
  if (!ok) throw new Error(`e2e: passo de receita proibido no e2e: ${c.argv.join(' ')}`)
}

// --- boot ---------------------------------------------------------------------------

async function main() {
  const sb = process.env.NXTAG_E2E_REUSE === '1' ? sandboxPaths() : createSandbox()
  const realBefore = realMainsState()
  seedFixedRun(sb.dataDir)
  const env = {
    ...process.env,
    NXTAG_PORT: String(E2E_API_PORT),
    NXTAG_HOST: '127.0.0.1',
    NXTAG_TOKEN: '',
    NXTAG_DATA_DIR: sb.dataDir,
    NXTAG_CODE_DIR: sb.codeDir,
    NXTAG_WORKTREES_DIR: sb.worktreesDir,
    NXTAG_APP_REPO: sb.roots.app,
    NXTAG_MASTRA_REPO: sb.roots.mastra,
    NXTAG_AGENTS_REPO: sb.roots.agents,
    NXTAG_KB_VAULT: 'nxt-e2e',
    NXTAG_KB_STATE_DIR: join(sb.dir, 'kb-state'),
  }
  const cfg = loadConfig(env)
  configureLibs(cfg)
  try {
    procs.init()
  } catch (e) {
    console.error('procs: boot falhou', e)
  }
  const sessions = fakeSessions(sb)
  const kb = fakeKb(cfg.kbVault)
  // como no boot real (`server/boot/server.ts`): tokens em DATA_DIR/access, loopback de verdade = operador
  const access = WITH_ACCESS ? createAccess({ dataDir: cfg.dataDir, loopbackRole: cfg.loopbackRole }) : undefined
  const ctx: AppContext = { cfg, roots: cfg.repos, sessions: sessions.mgr, procs, kb: kb.kb, dataDir: cfg.dataDir, ...(access ? { access } : {}) }

  const app = new Hono()
  access?.install(app)
  const features: string[] = []
  app.get('/api/health', (c) => c.json({ ok: true, e2e: true, access: !!access, deploy: deployEnabled(), features, roots: ctx.roots, dataDir: ctx.dataDir }))

  // só para o e2e: o papel do operador e a prova de que as mains reais não mudaram
  app.post('/api/__e2e/works/:id/operate', async (c) => {
    const r = await app.request(`/api/works/${c.req.param('id')}`)
    const w = (await r.json()) as { worktrees: { repo: string; path: string }[]; plan: { id: string } }
    const done = operate(w.worktrees)
    const plan = kb.plans.find((p) => p.slug === w.plan.id)
    if (plan) Object.assign(plan, { status: 'in-progress', tasks: [{ id: 'T01', title: 'ajustar o avançado com lesão', status: 'review' }] })
    return c.json({ committed: done, plan: plan ?? null })
  })
  app.get('/api/__e2e/mains', (c) => {
    const now = realMainsState()
    const changed = Object.keys(realBefore).filter((k) => realBefore[k] !== now[k])
    return c.json({ sandbox: sb.roots, changed, before: realBefore, now })
  })

  // sem `pnpm install` nos worktrees do sandbox (os `node_modules` são linkados no operate)
  const works = new WorksService({ ...depsFrom(ctx), install: false, readEvents: async (id) => sessions.events.get(id) ?? [] })
  for (const f of await discoverFeatures(SERVER_DIR)) {
    if (f.name === 'works') mount(app, works)
    else if (f.name === 'deploy') {
      // receitas SEMPRE falsas no e2e; ligado só com NXTAG_DEPLOY=1 no ambiente deste servidor
      mountDeploy(app, new DeployService({ works, roots: ctx.roots, recipes: fakeRecipes, enabled: () => deployEnabled(), dataDir: ctx.dataDir, ...(access ? { audit: (e) => void access.audit.log(e) } : {}) }))
    } else {
      const mod = (await import(pathToFileURL(f.file).href)) as { register: RegisterFeature }
      await mod.register(app, ctx)
    }
    features.push(f.name)
  }
  if (WEB_DIST) {
    if (!hasWebDist(WEB_DIST)) throw new Error(`e2e: NXTAG_E2E_WEB_DIST=${WEB_DIST} sem index.html (o playwright.config builda antes)`)
    registerWeb(app, WEB_DIST)
  }

  serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host }, (info) => {
    console.log(`agentic-nxt-agents (e2e) em http://127.0.0.1:${info.port} — sandbox ${sb.dir}; repos: ${Object.entries(sb.roots).map(([k, v]) => `${k}=${v}`).join(' ')}; features: ${features.join(', ')}; acesso: ${access ? 'tokens' : 'sem controle'}; publicar: ${deployEnabled() ? 'ligado (receita falsa)' : 'desligado'}; web: ${WEB_DIST ?? 'Vite à parte'}`)
    console.log(`mains reais lidas: ${Object.values(REPO_NAMES).join(', ')}`)
  })
  const bye = async () => {
    // previews de cards que o e2e possa ter subido
    for (const p of await procs.list().catch(() => [])) if (p.status === 'running') procs.stop(p.id)
    setTimeout(() => process.exit(0), 200)
  }
  process.on('SIGINT', () => void bye())
  process.on('SIGTERM', () => void bye())
}

void main()
