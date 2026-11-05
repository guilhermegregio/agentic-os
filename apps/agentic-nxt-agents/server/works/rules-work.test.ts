// Trabalho `regras` ponta a ponta numa sandbox em ~/code/.scratchpad: repos git criados das
// fixtures de regras do nxt-domain (iniciante-lesão), a feature Regras e a feature
// Trabalhos reais montadas juntas e um operador fake que aplica a mudança no worktree.
// Prova: os três modos abrem trabalho, a main não muda, o passo segue o rules-parity do
// worktree, `root=main` continua com a regra antiga e sem `regras:editar` nada acontece.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import { ProductRulesSchema, rulesFromScript, type Roots } from '@agentic-os/nxt-domain'
import { createApp } from '../boot/app.js'
import { loadConfig, SERVER_DIR } from '../boot/config.js'
import type { AppContext } from '../boot/context.js'
import { register as registerRules } from '../rules/routes.js'
import type { ChangeSetPreview, RulesDiff, RulesView } from '../rules/types.js'
import { mount } from './routes.js'
import { WorksService, type PlanLike } from './service.js'
import { deriveStep, type StepInput } from './steps.js'
import { WorkStore } from './store.js'
import { saveTestRun } from './test-runs.js'
import { humanTestsFrom } from './testing.js'
import type { WorkDetail } from './types.js'

const RFX = fileURLToPath(new URL('../../../../packages/nxt-domain/src/rules/__fixtures__/', import.meta.url))
const GEN = 'nxt-lift-iniciante-lesao'
const SCRATCH = join(homedir(), 'code', '.scratchpad')
const sandboxes: string[] = []
after(() => sandboxes.forEach((d) => rmSync(d, { recursive: true, force: true })))

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })
const commitAll = (dir: string, msg: string) => {
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-qm', msg)
}

/** Catálogo de vídeos do app: os 3 exercícios do script + 2 fora da lista curada (um sem vídeo). */
const CATALOG = [
  { name_canonical: 'Leg Press 45°', name_slug: 'leg-press-45', video_url: 'https://v/lp', group: 'QUAD' },
  { name_canonical: 'Supino Vertical Máquina', name_slug: 'supino-vertical-maquina', video_url: 'https://v/sv', group: 'PEITO' },
  { name_canonical: 'Afundo BW', name_slug: 'afundo-bw', video_url: 'https://v/af', group: 'QUAD' },
  { name_canonical: 'Remada Baixa', name_slug: 'remada-baixa', video_url: '', group: 'COSTAS' },
  { name_canonical: 'Leg Press Unilateral', name_slug: 'leg-press-unilateral', video_url: 'https://v/lpu', group: 'QUAD' },
]

/**
 * Sandbox com as 3 mains em git. `clean`: sem as references da skill e com a fonte única
 * gerada do script (rules-parity verde na main); senão a fixture inteira, sem fonte única
 * e com skill × script divergentes (para consolidar e alinhar).
 */
async function sandbox(clean: boolean) {
  mkdirSync(SCRATCH, { recursive: true })
  const root = mkdtempSync(join(SCRATCH, 'nxtag-t06-regras-'))
  sandboxes.push(root)
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  cpSync(join(RFX, 'agents'), roots.agents, { recursive: true })
  cpSync(join(RFX, 'mastra'), roots.mastra, { recursive: true })
  mkdirSync(roots.app)
  writeFileSync(join(roots.app, 'README.md'), 'app\n')
  mkdirSync(join(roots.mastra, 'apps/nxt-agents/src/lib'), { recursive: true })
  writeFileSync(join(roots.mastra, 'apps/nxt-agents/src/lib/exercise-catalog.ts'), `export const EXERCISE_CATALOG = ${JSON.stringify(CATALOG, null, 2)};\n`)
  if (clean) {
    rmSync(join(roots.agents, `skills/${GEN}/references`), { recursive: true })
    const source = { ...(await rulesFromScript(roots, GEN)), origin: 'fonte-unica' }
    writeFileSync(join(roots.agents, `skills/${GEN}/rules.json`), JSON.stringify(source, null, 2))
  }
  for (const r of Object.values(roots)) {
    sh(r, 'init', '-q')
    commitAll(r, 'main')
  }
  configureDevtools({ resolver: { list: async () => [] }, dataDir: join(root, 'devtools'), cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: join(root, 'worktrees'), maxProcs: 1, nxTimeoutMs: 1000 })
  return { root, roots, data: join(root, 'data') }
}

type Created = { id: string; cwd: string; prompt?: string }

/** Operador fake: guarda o prompt de cada sessão; quem "edita" é o próprio teste, no worktree. */
function fakeSessions() {
  const created: Created[] = []
  const events = new Map<string, UiEvent[]>()
  const live = new Map<string, unknown>()
  const closed = new Set<string>()
  const mgr = {
    create(o: Omit<Created, 'id'>) {
      const id = `s${created.length + 1}`
      events.set(id, o.prompt ? [{ kind: 'user_text', text: o.prompt, seq: 1, ts: Date.now() }] : [])
      const s = { id, cwd: o.cwd, state: 'idle', model: 'fake', lastSeq: 1, send: async () => {}, subscribe: () => () => {}, pendingPermissions: () => [], resolvePermission: () => false, interrupt: async () => {} }
      created.push({ id, ...o })
      live.set(id, s)
      return s
    },
    get: (id: string) => (closed.has(id) ? undefined : live.get(id)),
    stored: () => undefined,
    revive: () => undefined,
    close: (id: string) => closed.add(id),
  }
  return { mgr: mgr as unknown as SessionManager, created, events }
}

/** Regras + Trabalhos reais numa app só, sobre a sandbox. */

/** O operador manda o plano e a pessoa aprova (sem isso o app não prepara nem deixa escrever). */
async function approvePlan(svc: WorksService, id: string, repos: ('app' | 'mastra' | 'agents')[]) {
  await svc.sendPlan(id, { change: ['muda o treino do aluno'], why: 'pedido da pessoa', repos, files: [], test: ['gerar os cenários'] })
  await svc.approvePlan(id)
}

async function setup(clean: boolean) {
  const sb = await sandbox(clean)
  const sessions = fakeSessions()
  const plans: PlanLike[] = []
  const store = new WorkStore(sb.data)
  const svc = new WorksService({
    store,
    roots: sb.roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: { sessions: sessions.mgr, dataDir: sb.data, roots: sb.roots, apiBase: 'http://127.0.0.1:4762', worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [], knowledge: '# operador' },
    plans: async () => plans,
    activity: async () => undefined,
    kbDev: async (args) => {
      plans.push({ vault: 'nxt', slug: args[1], status: 'draft', tasks: [] })
      return { ok: true, output: 'ok' }
    },
    readEvents: async (id) => sessions.events.get(id) ?? [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
    humanTests: humanTestsFrom(sb.data),
  })
  const app = new Hono()
  mount(app, svc)
  const ctx = { roots: sb.roots, dataDir: sb.data, cfg: { worktreesDir: join(sb.root, 'worktrees') } } as unknown as AppContext
  registerRules(app, ctx)
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const res = await app.request(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, body: (await res.json()) as T }
  }
  const mainState = () => Object.values(sb.roots).map((r) => sh(r, 'status', '--porcelain') + sh(r, 'rev-parse', 'HEAD') + sh(r, 'branch', '--show-current'))
  return { ...sb, ...sessions, plans, store, svc, call, mainState }
}

const afundoTier = (v: RulesView) => v.generator.exercises.find((e) => e.name === 'Afundo BW')?.tier

// Cenários: "O botão abre trabalho e nunca salva direto", "Checklist das cópias no trabalho",
// "Pronto para validar só com rules-parity verde", "Regra nova só vale quando sobe"
test('mudar regras: prévia, trabalho regras com o change-set, gate do rules-parity no worktree e main intacta', async () => {
  const t = await setup(true)
  const before = t.mainState()
  const base = `/api/products/weight-training/rules`

  // prévia: não grava nada; aviso de vídeo e selo "ainda não está no ar"
  const pv = await t.call<ChangeSetPreview>('POST', `${base}/preview`, { generator: GEN, changes: [{ kind: 'add', exercise: 'Remada Baixa', tier: 'A', video: 'qualquer' }] })
  assert.equal(pv.status, 200, JSON.stringify(pv.body))
  assert.equal(pv.body.live, false)
  assert.deepEqual(pv.body.warnings.filter((w) => w.includes('sem vídeo no card')), ['“Remada Baixa”: sem vídeo no card'])
  assert.ok(pv.body.files.some((f) => f.repo === 'agents' && f.path === `skills/${GEN}/rules.json`))
  assert.ok(pv.body.files.some((f) => f.repo === 'mastra' && f.path.endsWith('/tier-list.ts')))

  // recusa: nada é criado
  const bad = await t.call<{ error: string; rejected: unknown[] }>('POST', `${base}/works`, { generator: GEN, changes: [{ kind: 'add', exercise: 'Remada Alta Inventada', tier: 'A', video: null }], text: 'x' })
  assert.equal(bad.status, 400)
  assert.match(bad.body.error, /o nome não está na lista/)
  assert.equal((await t.store.list()).length, 0)

  // abrir trabalho com a mudança e o motivo
  const opened = await t.call<{ workId: string }>('POST', `${base}/works`, { generator: GEN, changes: [{ kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' }], text: 'afundo virou exercício principal nas academias parceiras' })
  assert.equal(opened.status, 200, JSON.stringify(opened.body))
  const id = opened.body.workId
  const rec = (await t.store.get(id))!
  assert.equal(rec.kind, 'regras')
  assert.equal(rec.about, `mudar:${GEN}`)
  assert.deepEqual(rec.rules?.changes, [{ kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' }])
  assert.match(rec.ask, /academias parceiras/)
  assert.match(rec.ask, /“Afundo BW”: tier B → A/)
  const prompt = t.created[0].prompt ?? ''
  assert.match(prompt, /"kind": "tier"/, 'change-set em JSON no contexto do operador')
  assert.match(prompt, /Checklist de cópias/)
  assert.match(prompt, /fonte única primeiro, depois script → skill → lesão → vídeo → n8n/)
  assert.match(prompt, /Nada de seed, deploy, push ou merge/)
  assert.match(prompt, /atualizar no vault depois do merge/)
  assert.deepEqual(t.mainState(), before, 'abrir o trabalho não toca na main')

  // worktrees + plano aprovado com a task de código nos gates
  await approvePlan(t.svc, id, ['agents', 'mastra'])
  const prep = await t.svc.prepare(id, ['agents', 'mastra'])
  const wt = Object.fromEntries(prep.worktrees.map((w) => [w.repo, w.path])) as Record<'agents' | 'mastra', string>
  t.plans[0].status = 'approved'
  t.plans[0].tasks = [{ id: 'T01', title: 'mudar o tier do afundo', status: 'review' }]

  // operador fake: muda só a fonte única → o script diverge → fica em "Alterando" com a cópia que falta
  const src = join(wt.agents, `skills/${GEN}/rules.json`)
  const json = JSON.parse(readFileSync(src, 'utf8')) as { exercises: { name: string; tier: string }[] }
  json.exercises.find((e) => e.name === 'Afundo BW')!.tier = 'A'
  writeFileSync(src, JSON.stringify(json, null, 2))
  commitAll(wt.agents, 'fonte única: afundo tier A')
  let d: WorkDetail = await t.svc.detail(id)
  assert.equal(d.step, 3, JSON.stringify(d.blockers))
  assert.equal(d.rules?.parity[0].ok, false)
  assert.ok(d.blockers.some((b) => /falta alinhar a cópia script/.test(b) && /Afundo BW/.test(b)), JSON.stringify(d.blockers))
  assert.equal(d.ready.find((r) => r.id === 'rules-parity')?.done, false)
  const state = (path: string) => d.rules!.checklist.find((c) => c.path === path)?.state
  assert.equal(state(`skills/${GEN}/rules.json`), 'done')
  assert.equal(state('packages/nxt-lift-beginer-lesao-script/src/data/tier-list.ts'), 'todo')
  assert.ok(d.rules!.checklist.filter((c) => c.copy === 'validador').every((c) => c.state === 'after-merge'))

  // operador fake: muda o script → rules-parity verde → pode ir para "Sua validação"
  const tl = join(wt.mastra, 'packages/nxt-lift-beginer-lesao-script/src/data/tier-list.ts')
  writeFileSync(tl, readFileSync(tl, 'utf8').replace(`nome: 'Afundo BW', tier: 'B'`, `nome: 'Afundo BW', tier: 'A'`))
  commitAll(wt.mastra, 'script: afundo tier A')
  // a pessoa testa com este trabalho depois da última alteração
  saveTestRun(t.data, id, { by: 'human', at: new Date(Date.parse((await t.svc.detail(id)).lastChangeAt!) + 60_000).toISOString() })
  d = await t.svc.detail(id)
  assert.deepEqual(d.rules?.parity.map((p) => p.ok), [true], JSON.stringify(d.rules?.parity))
  assert.equal(d.step, 5, JSON.stringify(d.blockers))
  assert.equal(d.status, 'ready-to-validate')
  assert.equal(d.rules!.checklist.find((c) => c.path === 'packages/nxt-lift-beginer-lesao-script/src/data/tier-list.ts')?.state, 'done')

  // regra nova só vale quando sobe: a main continua com a antiga
  assert.equal(afundoTier((await t.call<RulesView>('GET', `${base}?generator=${GEN}&root=main`)).body), 'B')
  assert.equal(afundoTier((await t.call<RulesView>('GET', `${base}?generator=${GEN}`)).body), 'B')
  assert.equal(afundoTier((await t.call<RulesView>('GET', `${base}?generator=${GEN}&root=${id}`)).body), 'A')

  // aba "Regras" do trabalho: no ar × trabalho
  const diff = await t.call<RulesDiff>('GET', `/api/works/${id}/rules-diff`)
  assert.equal(diff.status, 200, JSON.stringify(diff.body))
  assert.deepEqual(diff.body.generators[0].rows, [{ section: 'Exercícios', rule: 'Afundo BW', main: 'tier B, quadriceps', work: 'tier A, quadriceps' }])

  // validar segue funcionando; a main não mudou em nenhum momento
  d = await t.svc.validate(id)
  assert.equal(d.step, 6)
  assert.deepEqual(t.mainState(), before)
})

// Cenário: "Consolidar regras abre um trabalho e não decide sozinho"
test('consolidar: trabalho com o rascunho validado pelo zod e cada divergência para decidir; main sem fonte única', async () => {
  const t = await setup(false)
  const before = t.mainState()
  const r = await t.call<{ workId: string }>('POST', '/api/products/weight-training/rules/consolidate', { generator: GEN })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const rec = (await t.store.get(r.body.workId))!
  assert.equal(rec.kind, 'regras')
  assert.equal(rec.about, `consolidar:${GEN}`)
  assert.equal(rec.rules?.mode, 'consolidar')
  assert.ok((rec.rules?.divergences?.length ?? 0) >= 3, JSON.stringify(rec.rules?.divergences))
  assert.ok(rec.rules!.divergences!.some((x) => x.startsWith('Tiers · tier S') && x.includes('skill: diferente')))
  // rascunho fora dos repos, válido no zod
  assert.ok(rec.rules?.draft?.startsWith(t.data), rec.rules?.draft)
  assert.ok(ProductRulesSchema.safeParse(JSON.parse(readFileSync(rec.rules!.draft!, 'utf8'))).success)
  const prompt = t.created[0].prompt ?? ''
  assert.match(prompt, /Não decida sozinho/)
  assert.match(prompt, /Divergências entre as cópias na main/)
  assert.match(prompt, new RegExp(rec.rules!.draft!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.ok(!existsSync(join(t.roots.agents, `skills/${GEN}/rules.json`)), 'a main continua sem a fonte única')
  assert.deepEqual(t.mainState(), before)
  // com fonte única não há o que consolidar
  const t2 = await setup(true)
  assert.equal((await t2.call('POST', '/api/products/weight-training/rules/consolidate', { generator: GEN })).status, 409)
})

// Cenário: "Abrir trabalho para alinhar uma divergência"
test('alinhar: trabalho com a regra, o valor de referência e as cópias que precisam mudar', async () => {
  const t = await setup(false)
  const before = t.mainState()
  const r = await t.call<{ workId: string }>('POST', '/api/products/weight-training/rules/align', { generator: GEN, rule: 'tier S' })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const rec = (await t.store.get(r.body.workId))!
  assert.equal(rec.about, `alinhar:${GEN}:tier S`)
  assert.equal(rec.rules?.mode, 'alinhar')
  assert.equal(rec.rules?.rule?.name, 'tier S')
  assert.ok(rec.rules?.rule?.copies.some((c) => c.startsWith('skill: diferente')), JSON.stringify(rec.rules?.rule))
  assert.match(t.created[0].prompt ?? '', /Valor do script \(o gerador ainda não tem fonte única\)/)
  const d = await t.svc.detail(r.body.workId)
  assert.ok(d.rules!.checklist.some((c) => c.copy === 'skill' && c.path.endsWith('parametros.md')))
  assert.equal((await t.call('POST', '/api/products/weight-training/rules/align', { generator: GEN, rule: 'tier Z' })).status, 404)
  assert.deepEqual(t.mainState(), before)
})

// Critério de passo puro: fixture de paridade vermelha × verde
test('passo do trabalho regras: rules-parity vermelho segura em Alterando; verde libera', () => {
  const ready: StepInput = {
    plan: { status: 'approved', tasks: [{ id: 'T01', title: 'c', status: 'review' }] },
    worktrees: [{ repo: 'agents', dirty: 0, ahead: 1 }],
    pairingBlockers: [],
    guardDenials: 0,
    session: { state: 'idle', pendingPermissions: 0 },
    test: { lastChangeAt: '2026-11-05T10:00:00Z', lastHumanTestAt: '2026-11-05T10:20:00Z' },
  }
  const red = deriveStep({ ...ready, rulesGate: { ok: false, blockers: ['iniciante: falta alinhar a cópia skill (2 regra(s))'] } })
  assert.equal(red.step, 3)
  assert.deepEqual(red.blockers, ['iniciante: falta alinhar a cópia skill (2 regra(s))'])
  const green = deriveStep({ ...ready, rulesGate: { ok: true, blockers: [] } })
  assert.equal(green.step, 5)
  assert.equal(green.ready.find((r) => r.id === 'rules-parity')?.done, true)
  assert.equal(deriveStep(ready).ready.some((r) => r.id === 'rules-parity'), false, 'outros tipos não ganham o item')
})

// Cenário: "Permissões das ações de escrita" (linha regras:editar)
test('sem regras:editar (ou sem trabalhos:criar): 403 e nenhum trabalho criado', async () => {
  const dataDir = mkdtempSync(join(SCRATCH, 'nxtag-t06-acesso-'))
  sandboxes.push(dataDir)
  const cfg = loadConfig({ NXTAG_DATA_DIR: dataDir, NXTAG_CODE_DIR: join(dataDir, 'code') })
  const stub = new Proxy({}, { get: () => () => undefined })
  const ctx = { cfg, roots: cfg.repos, sessions: stub, procs: stub, kb: { vault: 'nxt', harness: stub, planops: stub, activity: stub, projectinfo: stub }, dataDir } as unknown as AppContext
  const { app, access } = await createApp(ctx, { featuresDir: SERVER_DIR })
  const { token: validador } = await access.store.create({ name: 'val', role: 'validador' })
  const { token: soEditar } = await access.store.create({ name: 'ed', capabilities: ['ver', 'regras:editar'] })
  const post = (path: string, token: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'x-nxtag-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) }, { incoming: { socket: { remoteAddress: '100.64.0.9' } } })
  const base = '/api/products/weight-training/rules'
  for (const [path, body] of [
    [`${base}/preview`, { generator: GEN, changes: [] }],
    [`${base}/works`, { generator: GEN, changes: [{ kind: 'remove', exercise: 'Afundo BW' }], text: 'x' }],
    [`${base}/consolidate`, { generator: GEN }],
    [`${base}/align`, { generator: GEN, rule: 'tier S' }],
  ] as const) {
    const r = await post(path, validador, body)
    assert.equal(r.status, 403, path)
    assert.equal(((await r.json()) as { missing: string }).missing, 'regras:editar')
  }
  const r = await post(`${base}/works`, soEditar, { generator: GEN, changes: [], text: 'x' })
  assert.equal(r.status, 403)
  assert.equal(((await r.json()) as { missing: string }).missing, 'trabalhos:criar')
  // nem pelo POST /api/works genérico: trabalho `regras` também exige regras:editar
  const { token: soCriar } = await access.store.create({ name: 'cr', capabilities: ['ver', 'trabalhos:criar'] })
  const direct = await post('/api/works', soCriar, { kind: 'regras', text: 'x', rules: { generator: GEN, changes: [], mode: 'mudar', hasSource: false } })
  assert.equal(direct.status, 403)
  assert.equal(((await direct.json()) as { missing: string }).missing, 'regras:editar')
  assert.ok(!existsSync(join(dataDir, 'works.json')), 'sem efeito: nenhum trabalho gravado')
})

