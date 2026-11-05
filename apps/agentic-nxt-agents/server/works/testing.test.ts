// Contrato agentic-nxt-fluxo-do-trabalho, funcionalidade "Testar com este trabalho", lado
// server: quem disparou o run (pessoa × assistente), a última alteração dos worktrees, o
// item "Testado por você depois da última alteração" e validar recusado sem ele.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import type { Roots } from '@agentic-os/nxt-domain'
import { createAccess } from '../access/access.js'
import { byOf } from '../lab/by.js'
import { lastChangeOf } from './git.js'
import { planGateOf } from './plan.js'
import { mount } from './routes.js'
import { WorksService, type PlanLike } from './service.js'
import { WorkStore } from './store.js'
import { saveTestRun } from './test-runs.js'
import { humanTestsFrom, TESTED_ID, TESTED_LABEL, testedAfterChange, testedItem } from './testing.js'
import type { WorkDetail } from './types.js'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const remote = { incoming: { socket: { remoteAddress: '100.64.0.9' } } }

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'nxtag-testar-'))
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  for (const r of Object.values(roots)) {
    mkdirSync(r)
    sh(r, 'init', '-q')
    writeFileSync(join(r, 'README.md'), 'main\n')
    sh(r, 'add', '.')
    sh(r, 'commit', '-qm', 'init')
  }
  const data = join(root, 'data')
  configureDevtools({ resolver: { list: async () => [] }, dataDir: data, cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: join(root, 'worktrees'), maxProcs: 1, nxTimeoutMs: 1000 })
  const sessions = {
    create: (o: { cwd: string }) => ({ id: 's1', cwd: o.cwd, state: 'idle', model: 'fake', lastSeq: 0, send: async () => {}, subscribe: () => () => {}, pendingPermissions: () => [], resolvePermission: () => false, interrupt: async () => {} }),
    get: () => undefined,
    stored: () => undefined,
    revive: () => undefined,
    close: () => {},
  } as unknown as SessionManager
  const plans: PlanLike[] = []
  const access = createAccess({ dataDir: data, envToken: 'legado-admin' })
  const store = new WorkStore(data)
  const svc = new WorksService({
    store,
    roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: {
      sessions,
      dataDir: data,
      roots,
      apiBase: 'http://127.0.0.1:4749',
      token: access.operatorToken,
      worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [],
      planGate: (id) => {
        const w = store.peek(id)
        return w && planGateOf(w)
      },
      knowledge: '# operador',
    },
    plans: async () => plans,
    activity: async () => undefined,
    kbDev: async (args) => {
      plans.push({ vault: 'nxt', slug: args[1], status: 'draft', tasks: [] })
      return { ok: true, output: 'ok' }
    },
    readEvents: async () => [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
    humanTests: humanTestsFrom(data),
  })
  const app = new Hono()
  access.install(app)
  mount(app, svc)
  const call = (method: string, path: string, token: string) => app.request(path, { method, headers: { 'x-nxtag-token': token } }, remote)
  return { roots, data, svc, app, access, plans, call }
}

const PLAN = {
  change: ['Quem marca dor no ombro deixa de receber desenvolvimento na semana 3.'],
  why: 'O desenvolvimento força o ombro com lesão.',
  repos: [{ repo: 'mastra', why: 'o script do avançado com lesão' }],
  files: [{ repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts', note: 'ombro ativo tira desenvolvimento' }],
  test: ['Gerar os cenários no ar × neste trabalho.'],
}

/** Trabalho com plano aprovado, worktree em nxtapp-vps e uma alteração commitada (tasks com os gates verdes). */
async function changedWork(t: ReturnType<typeof setup>) {
  const { id } = await t.svc.ask({ text: 'na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento' })
  await t.svc.sendPlan(id, PLAN)
  await t.svc.approvePlan(id)
  const prep = await t.svc.prepare(id, ['mastra'])
  const wt = prep.worktrees[0].path
  writeFileSync(join(wt, 'mudanca.md'), 'x\n')
  sh(wt, 'add', '.')
  sh(wt, 'commit', '-qm', 'mudança')
  t.plans[0].status = 'approved'
  t.plans[0].tasks = [{ id: 'T01', title: 'script', status: 'review' }]
  return { id, wt }
}

const item = (d: WorkDetail) => d.ready.find((r) => r.id === TESTED_ID)!
const testar = (d: WorkDetail) => d.progress.stages.find((s) => s.label === 'Testar')!

// Cenário: "Botão leva à tela Testar já apontada para o trabalho"
test('o detalhe traz o link da tela Testar do produto já apontada para o trabalho', async () => {
  const t = setup()
  const { id } = await changedWork(t)
  const d = await t.svc.detail(id)
  assert.equal(d.testLink, `/products/${d.product}?tab=testar&work=${id}`)
})

// Cenário: "Item cobrado no 'Pronto para validar'"
test('o "Pronto para validar" cobra o item, com a última alteração e o seu último teste', async () => {
  const t = setup()
  const { id } = await changedWork(t)
  const d = await t.svc.detail(id)
  assert.equal(item(d).label, TESTED_LABEL)
  assert.equal(item(d).done, false)
  assert.ok(d.lastChangeAt, 'detalhe expõe a última alteração')
  assert.equal(d.lastHumanTestAt, undefined)
  assert.match(item(d).evidence ?? '', /^última alteração .+ · você ainda não testou com este trabalho$/)
  assert.equal(d.step, 4)
  assert.equal(testar(d).state, 'current')
  assert.equal(testar(d).text, 'falta você testar com este trabalho depois da última alteração')
})

// Cenário: "Teste seu depois da última alteração marca o item"
test('um cenário gerado por você depois da última alteração marca o item e libera "Sua validação"', async () => {
  const t = setup()
  const { id } = await changedWork(t)
  const changedAt = (await t.svc.detail(id)).lastChangeAt!
  saveTestRun(t.data, id, { by: 'human', at: new Date(Date.parse(changedAt) + 20 * 60_000).toISOString() })
  const d = await t.svc.detail(id)
  assert.equal(item(d).done, true, item(d).evidence)
  assert.match(item(d).evidence ?? '', /^última alteração .+ · seu último teste .+$/)
  assert.ok(d.lastHumanTestAt && d.lastHumanTestAt > changedAt)
  assert.equal(d.step, 5)
  assert.equal(testar(d).state, 'done')
  assert.equal(testar(d).at, d.lastHumanTestAt)
  // validar passa
  assert.equal((await t.svc.validate(id)).step, 6)
})

// Cenário: "Alteração nova depois do teste desmarca o item"
test('alteração nova depois do teste desmarca o item e o topo avisa', async () => {
  const t = setup()
  const { id, wt } = await changedWork(t)
  await sleep(1000) // o commit conta até o fim do segundo dele
  saveTestRun(t.data, id, { by: 'human' })
  assert.equal(item(await t.svc.detail(id)).done, true)
  await sleep(20)
  // o assistente altera um arquivo do trabalho (ainda não commitado)
  writeFileSync(join(wt, 'mudanca.md'), 'y\n')
  let d = await t.svc.detail(id)
  assert.equal(item(d).done, false)
  assert.ok(d.lastChangeAt! > d.lastHumanTestAt!, `${d.lastChangeAt} > ${d.lastHumanTestAt}`)
  assert.match(item(d).evidence ?? '', /seu último teste \(.+\) é de antes dela/)
  assert.match(d.progress.headline, /seu último teste é de antes da última alteração/)
  // commitado também conta como alteração (mesmo no mesmo segundo de um teste novo)
  saveTestRun(t.data, id, { by: 'human' })
  sh(wt, 'commit', '-qam', 'mais uma')
  d = await t.svc.detail(id)
  assert.equal(item(d).done, false)
  assert.match(testar(d).text, /antes da última alteração/)
})

// Cenário: "Teste disparado pelo assistente não conta"
test('só o que o assistente gerou (ou run sem quem, que falhou ou fora de cenário) não conta', async () => {
  const t = setup()
  const { id } = await changedWork(t)
  await sleep(5)
  saveTestRun(t.data, id, { by: 'operator' })
  saveTestRun(t.data, id) // run de antes do campo `by`
  saveTestRun(t.data, id, { by: 'human', status: 'failed' })
  saveTestRun(t.data, id, { by: 'human', status: 'running' })
  saveTestRun(t.data, id, { by: 'human', scenarioId: '' }) // respostas soltas, não um cenário
  saveTestRun(t.data, 'outro-trabalho', { by: 'human' })
  const d = await t.svc.detail(id)
  assert.equal(item(d).done, false)
  assert.equal(d.lastHumanTestAt, undefined)
  assert.equal(d.step, 4)
})

// Cenário: "Validar sem o teste é recusado"
test('validar sem o teste é recusado dizendo que falta testar depois da última alteração', async () => {
  const t = setup()
  const { id } = await changedWork(t)
  const r = await t.call('POST', `/api/works/${id}/validate`, 'legado-admin')
  assert.equal(r.status, 409)
  const body = (await r.json()) as { error: string; testLink: string }
  assert.match(body.error, /falta testar com este trabalho depois da última alteração/)
  assert.equal(body.testLink, `/products/weight-training?tab=testar&work=${id}`)
  // teste do assistente também não libera
  saveTestRun(t.data, id, { by: 'operator' })
  await assert.rejects(t.svc.validate(id), (e: Error & { status?: number }) => e.status === 409 && /falta testar com este trabalho/.test(e.message))
})

// --- quem disparou: pessoa × assistente -------------------------------------------------

test('byOf: token do assistente é sempre `operator`; pessoa por socket é `human`; em processo vale o repassado', async () => {
  const t = setup()
  const app = new Hono()
  t.access.install(app)
  app.post('/api/x', async (c) => c.json({ by: byOf(c, ((await c.req.json().catch(() => ({}))) as { by?: unknown }).by) }))
  const by = async (init: { token?: string; body?: unknown }, env?: unknown) => {
    const r = await app.request('/api/x', { method: 'POST', headers: { 'content-type': 'application/json', ...(init.token ? { 'x-nxtag-token': init.token } : {}) }, body: JSON.stringify(init.body ?? {}) }, env)
    return ((await r.json()) as { by: string }).by
  }
  // o assistente nunca grava `human`, nem pedindo
  assert.equal(await by({ token: t.access.operatorToken, body: { by: 'human' } }, remote), 'operator')
  assert.equal(await by({ token: t.access.operatorToken, body: { by: 'human' } }), 'operator')
  // pessoa por socket: `human`, e o corpo não muda isso
  assert.equal(await by({ token: 'legado-admin' }, remote), 'human')
  assert.equal(await by({ token: 'legado-admin', body: { by: 'operator' } }, remote), 'human')
  assert.equal(await by({}, { incoming: { socket: { remoteAddress: '127.0.0.1' } } }), 'human')
  // em processo (uma feature chamando o Lab): o que a rota de fora repassou; sem isso, não conta
  assert.equal(await by({ body: { by: 'human' } }), 'human')
  assert.equal(await by({ body: { by: 'operator' } }), 'operator')
  assert.equal(await by({}), 'operator')
})

// --- peças puras ----------------------------------------------------------------------

test('testedAfterChange e o item: sem alteração não há o que testar; teste tem de ser depois', () => {
  assert.equal(testedAfterChange({}), false)
  assert.equal(testedAfterChange({ lastHumanTestAt: '2026-11-05T10:20:00Z' }), false)
  assert.equal(testedAfterChange({ lastChangeAt: '2026-11-05T10:00:00Z' }), false)
  assert.equal(testedAfterChange({ lastChangeAt: '2026-11-05T10:00:00Z', lastHumanTestAt: '2026-11-05T10:20:00Z' }), true)
  assert.equal(testedAfterChange({ lastChangeAt: '2026-11-05T10:30:00Z', lastHumanTestAt: '2026-11-05T10:20:00Z' }), false)
  assert.equal(testedItem({}).evidence, 'nenhuma alteração ainda')
})

test('lastChangeOf: último commit à frente da main ou arquivo não commitado (novo, alterado, apagado)', async () => {
  const t = setup()
  const { wt } = await changedWork(t)
  const committed = await lastChangeOf(wt)
  assert.ok(committed)
  await sleep(1100)
  writeFileSync(join(wt, 'novo.md'), 'n\n')
  const dirty = await lastChangeOf(wt)
  assert.ok(dirty! > committed!, `${dirty} > ${committed}`)
  sh(wt, 'add', '.')
  sh(wt, 'commit', '-qm', 'novo')
  await sleep(1100)
  sh(wt, 'rm', '-q', 'novo.md')
  assert.ok((await lastChangeOf(wt))! > dirty!)
  assert.equal(await lastChangeOf(t.roots.agents), undefined, 'main sem nada à frente nem sujo')
})
