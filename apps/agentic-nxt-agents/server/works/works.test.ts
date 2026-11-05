import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import type { Roots } from '@agentic-os/nxt-domain'
import type { Question } from '@agentic-os/nxt-domain'
import { checkTool } from '../operator/guard.js'
import { messagesFromEvents } from '../operator/session.js'
import { pairingImpact, placeOfFile } from './impact.js'
import { inferKind, inferProduct } from './infer.js'
import { mount } from './routes.js'
import { deploySteps, needOf, WorkError, WorksService, type PlanLike, type WorkListItem } from './service.js'
import { deriveStep, type StepInput } from './steps.js'
import { WorkStore } from './store.js'
import { saveTestRun } from './test-runs.js'
import { humanTestsFrom } from './testing.js'
import type { WorkDetail } from './types.js'

// --- derivação dos 7 passos -----------------------------------------------------

// testado por você depois da última alteração (o item que "Testar com este trabalho" cobra)
const baseStep: StepInput = { plan: null, worktrees: [], pairingBlockers: [], guardDenials: 0, session: { state: 'idle', pendingPermissions: 0 }, test: { lastChangeAt: '2026-11-05T10:00:00Z', lastHumanTestAt: '2026-11-05T10:20:00Z' } }
const code = (status: string) => ({ id: 'T01', title: 'código', status })
const tb = (status: string) => ({ id: 'TB', title: 'contrato', status, gate: 'human', stage: 'behaviors' })
const clean = [{ repo: 'agents', dirty: 0, ahead: 2 }]

test('passo derivado nos 7 estados', () => {
  assert.equal(deriveStep(baseStep).step, 1)
  assert.equal(deriveStep({ ...baseStep, plan: { status: 'draft', tasks: [] } }).step, 2)
  assert.equal(deriveStep({ ...baseStep, plan: { status: 'approved', tasks: [tb('todo'), code('todo')] } }).step, 2, 'gate de contrato aberto')
  assert.equal(deriveStep({ ...baseStep, plan: { status: 'approved', tasks: [tb('done'), code('doing')] }, worktrees: clean }).step, 3)
  assert.equal(deriveStep({ ...baseStep, plan: { status: 'approved', tasks: [code('review')] }, worktrees: [{ repo: 'agents', dirty: 2, ahead: 1 }] }).step, 4, 'worktree sujo')
  const five = deriveStep({ ...baseStep, plan: { status: 'in-progress', tasks: [tb('done'), code('review')] }, worktrees: clean })
  assert.equal(five.step, 5)
  assert.equal(five.status, 'ready-to-validate')
  assert.equal(deriveStep({ ...baseStep, plan: { status: 'in-progress', tasks: [code('review')] }, worktrees: clean, test: { lastChangeAt: '2026-11-05T10:00:00Z' } }).step, 4, 'sem teste seu')
  const ship = { approvedAt: 'x', approvedBy: 'g', merges: [], deploySteps: [] }
  assert.equal(deriveStep({ ...baseStep, ship }).step, 6)
  assert.equal(deriveStep({ ...baseStep, ship }).status, 'ready-to-ship')
  assert.equal(deriveStep({ ...baseStep, ship, publishedAt: 'y' }).step, 7)
  assert.equal(deriveStep({ ...baseStep, ship, publishedAt: 'y' }).status, 'published')
})

// Cenário: "Mudança de pergunta não avança com lugar desencontrado"
test('pergunta com lugar desencontrado segura no passo 4, com o motivo', () => {
  const r = deriveStep({ ...baseStep, plan: { status: 'approved', tasks: [code('done')] }, worktrees: clean, pairingBlockers: ['Preferências do plano desencontrado em “Limitação”'] })
  assert.equal(r.step, 4)
  assert.deepEqual(r.blockers, ['Preferências do plano desencontrado em “Limitação”'])
  assert.equal(r.ready.find((x) => x.id === 'pairing')?.done, false)
})

test('situação: esperando você, trabalhando, parado', () => {
  assert.equal(deriveStep({ ...baseStep, session: { state: 'idle', pendingPermissions: 1 } }).status, 'waiting-human')
  assert.equal(deriveStep({ ...baseStep, session: { state: 'running', pendingPermissions: 0 } }).status, 'working')
  assert.equal(deriveStep({ ...baseStep, session: { state: 'idle', pendingPermissions: 0, lastOperatorText: 'Bloqueia ou só reduz carga?' } }).status, 'waiting-human')
  assert.equal(deriveStep({ ...baseStep, session: null, activity: 'stale' }).status, 'stale')
})

// Cenário: "Faixa Precisa de você"
test('Precisa de você: pergunta pendente, permissão pendente e resumo para validar', () => {
  const msg = (role: 'operator' | 'tool' | 'user', text: string, pending?: boolean) => ({ id: text, role, text, at: 'x', ...(pending != null ? { permission: { id: 'p1', pending } } : {}) })
  const base = {
    status: 'waiting-human',
    step: 3,
    plan: { id: 'p', vault: 'nxt', tasksDone: 0, tasksTotal: 2 },
    ready: [],
    impact: [],
    session: { id: 's', model: 'm', state: 'idle', messages: [msg('operator', 'Li o pedido e o script. Antes de mexer: tiro o desenvolvimento de vez? Ou só reduzo a carga?')] },
  } as unknown as WorkDetail
  assert.equal(needOf(base), 'O assistente pergunta: tiro o desenvolvimento de vez? Ou só reduzo a carga?')
  assert.equal(needOf({ ...base, session: { ...base.session, messages: [msg('operator', 'Vou mexer no worktree.')] } }), 'O assistente está esperando sua resposta.')
  assert.equal(needOf({ ...base, session: { ...base.session, messages: [msg('tool', 'pede permissão: `rm -rf dist`', true)] } }), 'O assistente pede permissão: `rm -rf dist`')
  const ready = {
    ...base,
    status: 'ready-to-validate',
    step: 5,
    plan: { ...base.plan, tasksDone: 2, tasksTotal: 2 },
    ready: [{ id: 'a', label: 'a', done: true }, { id: 'b', label: 'b', done: true }],
    impact: [{ place: 'skill', label: 'Skill: 1 arquivo(s) alterado(s)', state: 'done' }, { place: 'script', label: 'Script: 2 arquivo(s) alterado(s)', state: 'done' }],
    tests: { scenarios: 7, better: 1, worse: 2, same: 4 },
  } as WorkDetail
  assert.equal(needOf(ready), 'Pronto para você validar: checklist 2/2 · tasks 2/2 · cenários: 1 melhorou, 2 piorou, 4 igual · muda skill, script')
  assert.equal(needOf({ ...ready, status: 'working' }), undefined, 'trabalhando: não depende de você')
})

test('impacto: lugares das perguntas mexidas e dos arquivos', () => {
  const cell = (state: 'ok' | 'diff' | 'n/a', text: string = state) => ({ state, text })
  const q: Question = {
    key: 'jointLimitation',
    section: 'Saúde',
    title: 'Limitação articular',
    kind: 'multi',
    options: [{ value: 'wrist', label: 'Punho', change: 'added' }],
    surfaces: { anamnese: cell('ok'), preferencias: cell('diff', 'faltam wrist'), resumo: cell('n/a'), mastra: cell('ok'), gerador: cell('ok') },
    change: 'changed',
  }
  const r = pairingImpact([q, { ...q, key: 'x', change: undefined }])
  assert.equal(r.blockers.length, 1)
  assert.match(r.blockers[0], /Preferências do plano.*Limitação articular.*faltam wrist/)
  assert.equal(r.impact.find((i) => i.place === 'preferencias')?.state, 'todo')
  assert.equal(placeOfFile('mastra', 'packages/nxt-lift-advanced-lesao-script/src/a.ts'), 'script')
  assert.equal(placeOfFile('agents', 'skills/nxt-lift-avancado-lesao/SKILL.md'), 'skill')
  assert.equal(placeOfFile('app', 'packages/plan-core/src/domain/preferences-catalog.ts'), 'preferencias')
})

test('produto e tipo inferidos do pedido', () => {
  assert.equal(inferProduct('na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento'), 'weight-training')
  assert.equal(inferProduct('Força para Corredores: liberar pliometria'), 'strength-runners')
  assert.equal(inferProduct('quem treina para maratona precisa de 120 min'), 'running')
  assert.equal(inferKind('Adicionar uma opção na pergunta de limitação'), 'anamnese')
  assert.equal(inferKind('Trocar a skill de mobilidade por um script'), 'skill→script')
  assert.deepEqual(deploySteps(['app', 'mastra'], 'b').length, 3)
})

// --- serviço com repos git de verdade ------------------------------------------------

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })

function fakeRepos() {
  const root = mkdtempSync(join(tmpdir(), 'nxtag-works-'))
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  for (const r of Object.values(roots)) {
    mkdirSync(r)
    sh(r, 'init', '-q')
    writeFileSync(join(r, 'README.md'), 'main\n')
    sh(r, 'add', '.')
    sh(r, 'commit', '-qm', 'init')
  }
  const wtDir = join(root, 'worktrees')
  configureDevtools({ resolver: { list: async () => [] }, dataDir: join(root, 'data'), cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: wtDir, maxProcs: 1, nxTimeoutMs: 1000 })
  return { root, roots, wtDir, data: join(root, 'data') }
}

type Created = { id: string; cwd: string; prompt?: string; additionalDirectories?: string[]; systemPromptAppend?: string; guard?: (t: string, i: Record<string, unknown>) => string | null }

function fakeSessions() {
  const created: Created[] = []
  const events = new Map<string, UiEvent[]>()
  const closed = new Set<string>()
  const live = new Map<string, unknown>()
  const mgr = {
    create(o: Omit<Created, 'id'>) {
      const id = `s${created.length + 1}`
      const ev: UiEvent[] = o.prompt ? [{ kind: 'user_text', text: o.prompt, seq: 1, ts: Date.now() }] : []
      events.set(id, ev)
      const s = {
        id,
        cwd: o.cwd,
        state: 'idle',
        model: 'fake',
        lastSeq: ev.length,
        send: async (text: string) => void ev.push({ kind: 'user_text', text, seq: ev.length + 1, ts: Date.now() }),
        subscribe: () => () => {},
        pendingPermissions: () => [],
        resolvePermission: () => false,
        interrupt: async () => {},
        permissionMode: (o as { permissionMode?: string }).permissionMode,
        async setPermissionMode(m: string) {
          this.permissionMode = m
        },
        async setModel(m: string) {
          this.model = m
        },
      }
      created.push({ id, ...o })
      live.set(id, s)
      return s
    },
    get: (id: string) => (closed.has(id) ? undefined : live.get(id)),
    stored: () => undefined,
    revive: () => undefined,
    close: (id: string) => closed.add(id),
  }
  return { mgr: mgr as unknown as SessionManager, created, events, closed }
}

function setup() {
  const repos = fakeRepos()
  const sessions = fakeSessions()
  const plans: PlanLike[] = []
  const kbCalls: string[][] = []
  let blockers: string[] = []
  const store = new WorkStore(repos.data)
  const svc = new WorksService({
    store,
    roots: repos.roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: { sessions: sessions.mgr, dataDir: repos.data, roots: repos.roots, apiBase: 'http://127.0.0.1:4762', worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [], knowledge: '# operador' },
    plans: async () => plans,
    activity: async () => undefined,
    kbDev: async (args) => {
      kbCalls.push(args)
      plans.push({ vault: 'nxt', slug: args[1], status: 'draft', tasks: [] })
      return { ok: true, output: 'ok' }
    },
    readEvents: async (id) => sessions.events.get(id) ?? [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers }),
    humanTests: humanTestsFrom(repos.data),
  })
  return { ...repos, ...sessions, plans, kbCalls, svc, store, setBlockers: (b: string[]) => (blockers = b) }
}


/** O operador manda o plano e a pessoa aprova (sem isso o app não prepara nem deixa escrever). */
async function approvePlan(svc: WorksService, id: string, repos: ('app' | 'mastra' | 'agents')[]) {
  await svc.sendPlan(id, { change: ['muda o treino do aluno'], why: 'pedido da pessoa', repos, files: [], test: ['gerar os cenários'] })
  await svc.approvePlan(id)
}

const mainState = (roots: Roots) => Object.values(roots).map((r) => sh(r, 'status', '--porcelain') + sh(r, 'rev-parse', 'HEAD') + sh(r, 'branch', '--show-current'))
const tick = () => new Promise((r) => setTimeout(r, 30))

test('trabalho ponta a ponta: pedir, preparar, validar, no ar, encerrar', async () => {
  const t = setup()
  const before = mainState(t.roots)

  // Cenário: "Pedir um ajuste cria um trabalho"
  const ask = 'na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento'
  const { id, workId } = await t.svc.ask({ text: ask })
  assert.equal(id, workId)
  let d = await t.svc.detail(id)
  assert.equal(d.product, 'weight-training')
  assert.equal(d.step, 1)
  assert.equal(d.session.messages[0].role, 'user')
  assert.equal(d.session.messages[0].text, ask)
  assert.equal(t.created[0].prompt, ask)
  assert.ok(t.created[0].systemPromptAppend?.includes('# operador'))
  assert.ok(t.created[0].systemPromptAppend?.includes(`/api/works/${id}/prepare`))

  // Cenário: "Trabalho cria worktrees só nos repos que toca"
  await approvePlan(t.svc, id, ['agents', 'mastra'])
  const prep = await t.svc.prepare(id, ['agents', 'mastra'])
  assert.deepEqual(prep.worktrees.map((w) => w.repo), ['agents', 'mastra'])
  for (const w of prep.worktrees) assert.ok(existsSync(w.path), w.path)
  const branch = d.branch
  assert.equal(sh(prep.worktrees[0].path, 'branch', '--show-current').trim(), branch)
  assert.equal(sh(prep.worktrees[1].path, 'branch', '--show-current').trim(), branch)
  assert.equal(sh(t.roots.app, 'worktree', 'list').trim().split('\n').length, 1, 'sem worktree no app')
  assert.deepEqual(mainState(t.roots), before, 'mains intactas')
  assert.deepEqual(t.kbCalls[0].slice(0, 5), ['start', d.plan.id, '--vault', 'nxt', '--project'])
  assert.equal(t.kbCalls[0][5], 'nxt-training-agents')

  // operador sai da pasta do trabalho e reabre no worktree principal, com o guard
  await tick()
  const op = t.created.at(-1)!
  assert.equal(op.cwd, prep.worktrees[0].path)
  assert.ok(op.additionalDirectories?.includes(prep.worktrees[1].path))
  assert.ok(t.closed.has(t.created[0].id))
  assert.match(op.guard!('Bash', { command: 'cd x && git push' }) ?? '', /negado pelo guard de deploy/)
  assert.match(op.guard!('Edit', { file_path: join(t.roots.mastra, 'README.md') }) ?? '', /fora dos worktrees/)
  assert.equal(op.guard!('Edit', { file_path: join(prep.worktrees[1].path, 'README.md') }), null)

  // plano → alterando → testando → sua validação
  d = await t.svc.detail(id)
  assert.equal(d.step, 2)
  t.plans[0].status = 'approved'
  t.plans[0].tasks = [{ id: 'T01', title: 'skill e script', status: 'doing' }]
  assert.equal((await t.svc.detail(id)).step, 3)
  for (const w of prep.worktrees) writeFileSync(join(w.path, 'mudanca.md'), 'x\n')
  t.plans[0].tasks[0].status = 'review'
  d = await t.svc.detail(id)
  assert.equal(d.step, 4, 'sujo e sem commit')
  await assert.rejects(t.svc.validate(id), (e: WorkError) => e.status === 409)
  for (const w of prep.worktrees) {
    sh(w.path, 'add', '.')
    sh(w.path, 'commit', '-qm', 'mudança')
  }
  t.setBlockers(['Preferências do plano desencontrado em “Limitação articular”'])
  d = await t.svc.detail(id)
  assert.equal(d.step, 4)
  assert.deepEqual(d.blockers, ['Preferências do plano desencontrado em “Limitação articular”'])
  t.setBlockers([])
  d = await t.svc.detail(id)
  assert.equal(d.step, 4, 'falta o seu teste com este trabalho')
  await assert.rejects(t.svc.validate(id), /falta testar com este trabalho depois da última alteração/)
  saveTestRun(t.data, id, { by: 'human', at: new Date(Date.parse(d.lastChangeAt!) + 60_000).toISOString() })
  d = await t.svc.detail(id)
  assert.equal(d.step, 5)
  assert.equal(d.status, 'ready-to-validate')
  assert.ok(d.ready.every((r) => r.done))
  // Cenário: "Faixa Precisa de você" — frase do passo e do checklist, não a última fala
  const item = ((await t.svc.list()) as WorkListItem[]).find((w) => w.id === id)!
  assert.match(item.need ?? '', /^Pronto para você validar: checklist 6\/6 · tasks 1\/1/)

  // Cenário: "Validar leva a pronto para produção"
  d = await t.svc.validate(id)
  assert.equal(d.step, 6)
  assert.deepEqual(d.ship!.merges, [
    { repo: 'agents', branch, commits: 1 },
    { repo: 'mastra', branch, commits: 1 },
  ])
  assert.equal(d.ship!.approvedBy, 'Guilherme')
  assert.ok(d.ship!.deploySteps.length >= 2)
  const queue = (await t.svc.list({ status: 'ready-to-ship' })) as { id: string }[]
  assert.deepEqual(queue.map((w) => w.id), [id])

  // Cenário: "Marcar como no ar só depois do merge"
  await assert.rejects(t.svc.publish(id), /falta mergear .* nxt-training-agents e nxtapp-vps/)
  sh(t.roots.agents, 'merge', '-q', '--no-edit', branch)
  await assert.rejects(t.svc.publish(id), (e: Error) => /nxtapp-vps/.test(e.message) && !/nxt-training-agents/.test(e.message))
  sh(t.roots.mastra, 'merge', '-q', '--no-edit', branch)
  d = await t.svc.publish(id)
  assert.equal(d.step, 7)
  assert.equal(d.status, 'published')

  // Cenário: "Encerrar trabalho pede confirmação"
  await assert.rejects(t.svc.close(id, {}), (e: WorkError) => e.status === 409 && e.extra.requiresConfirmation === id)
  for (const w of prep.worktrees) assert.ok(existsSync(w.path), 'nada removido sem confirmar')
  const closed = await t.svc.close(id, { confirm: id })
  assert.equal(closed.removed.length, 2)
  assert.ok(closed.mainsUntouched)
  for (const w of prep.worktrees) assert.ok(!existsSync(w.path))
  assert.equal(sh(t.roots.agents, 'worktree', 'list').trim().split('\n').length, 1)
})

test('encerrar sem merge remove os worktrees e não toca na main', async () => {
  const t = setup()
  const before = mainState(t.roots)
  const { id } = await t.svc.ask({ text: 'ajuste de teste' })
  await approvePlan(t.svc, id, ['app'])
  const prep = await t.svc.prepare(id, ['app'])
  writeFileSync(join(prep.worktrees[0].path, 'a.md'), 'a\n')
  sh(prep.worktrees[0].path, 'add', '.')
  sh(prep.worktrees[0].path, 'commit', '-qm', 'a')
  const r = await t.svc.close(id, { confirm: id })
  assert.equal(r.removed.length, 1)
  assert.ok(!existsSync(prep.worktrees[0].path))
  assert.deepEqual(mainState(t.roots), before)
  assert.equal((await t.store.get(id))?.closedAt !== undefined, true)
})

test('rotas: superset da feature Sync, filtro ?about= e confirmação no encerrar', async () => {
  const t = setup()
  const app = new Hono()
  mount(app, t.svc)
  const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  const r = await post('/api/works', { title: 'Conserto: verify aponta para arquivo inexistente', kind: 'sync', repos: ['mastra'], context: 'verify-paths: 6 scripts', product: 'weight-training', about: 'sync:verify-paths', text: 'Arrumar o verify dos scripts' })
  assert.equal(r.status, 200)
  const created = (await r.json()) as { id: string; workId: string }
  assert.equal(created.id, created.workId)
  assert.match(t.created[0].prompt ?? '', /verify-paths: 6 scripts/)
  assert.match(t.created[0].prompt ?? '', /mastra/)

  const one = (await (await app.request('/api/works?about=sync:verify-paths')).json()) as { id: string; kind: string; title: string; about: string }[]
  assert.deepEqual(one.map((w) => [w.id, w.kind, w.about]), [[created.id, 'sync', 'sync:verify-paths']])
  assert.match(one[0].title, /^Conserto: verify/)
  assert.deepEqual(await (await app.request('/api/works?about=sync:outro')).json(), [])

  assert.equal((await post('/api/works', { text: '' })).status, 400)
  assert.equal((await post('/api/works', { text: 'x', repos: ['nope'] })).status, 400)
  assert.equal((await app.request('/api/works/w-999')).status, 404)

  const cont = (await (await post('/api/works', { workId: created.id, text: 'mais um detalhe' })).json()) as { id: string; created: boolean }
  assert.deepEqual([cont.id, cont.created], [created.id, false])

  const noConfirm = await post(`/api/works/${created.id}/close`, {})
  assert.equal(noConfirm.status, 409)
  assert.equal(((await noConfirm.json()) as { requiresConfirmation: string }).requiresConfirmation, created.id)
})

test('conversa: guard aparece como "negado pelo guard de deploy" com o comando', () => {
  const message = checkTool('Bash', { command: 'git push' }, { cwd: '/w', writableRoots: () => ['/w'] })!
  const msgs = messagesFromEvents([
    { kind: 'user_text', text: 'oi', seq: 1, ts: 1 },
    { kind: 'sdk', seq: 2, ts: 2, msg: { type: 'assistant', message: { content: [{ type: 'text', text: 'vou subir' }, { type: 'tool_use', name: 'Bash', input: { command: 'git push' } }] } } as never },
    { kind: 'guard_denied', toolName: 'Bash', input: { command: 'git push' }, message, seq: 3, ts: 3 },
  ])
  assert.deepEqual(msgs.map((m) => m.role), ['user', 'operator', 'tool', 'guard'])
  assert.match(msgs[3].text, /^negado pelo guard de deploy: `git push`/)
})

test('conversa: modo de permissão e modelo por trabalho (rota valida, aplica na sessão viva e vale na próxima)', async () => {
  const t = setup()
  const app = new Hono()
  mount(app, t.svc)
  const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const { id } = await t.svc.ask({ text: 'ajuste qualquer no iniciante' })
  assert.equal((t.created[0] as { permissionMode?: string }).permissionMode, 'auto')
  assert.equal((await t.svc.detail(id)).session.permissionMode, 'auto')

  assert.equal((await post(`/api/works/${id}/session/config`, { permissionMode: 'plan' })).status, 400)
  assert.equal((await post(`/api/works/${id}/session/config`, { model: 'gpt' })).status, 400)
  assert.equal((await post(`/api/works/${id}/session/config`, {})).status, 400)

  const r = await post(`/api/works/${id}/session/config`, { permissionMode: 'default', model: 'haiku' })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { permissionMode: 'default', model: 'haiku' })
  const live = t.mgr.get(t.created[0].id) as unknown as { permissionMode: string; model: string }
  assert.deepEqual([live.permissionMode, live.model], ['default', 'haiku'])
  const d = await t.svc.detail(id)
  assert.equal(d.session.permissionMode, 'default')

  // sessão nova do mesmo trabalho já nasce com a escolha
  t.closed.add(t.created[0].id)
  await t.svc.send(id, 'continua')
  const next = t.created.at(-1) as { permissionMode?: string; model?: string }
  assert.deepEqual([next.permissionMode, next.model], ['default', 'haiku'])
})
