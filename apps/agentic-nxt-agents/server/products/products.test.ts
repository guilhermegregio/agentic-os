import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Simulation } from '@agentic-os/nxt-domain'
import { testApp, workTree } from '../sync/test-kit.js'
import type { WorkRef } from '../sync/works.js'
import type { Product, ProductSummary } from './build.js'
import { register } from './routes.js'
import { Lab } from '../lab/lab.js'
import { LabStore, Queue } from '../lab/store.js'
import { fakePlan, fakeRules, periodizedRunner } from '../lab/test-kit.js'
import { LabError, type GenerateRequest, type TargetOption } from '../lab/types.js'


const cleanups: (() => Promise<unknown>)[] = []
after(() => Promise.all(cleanups.map((f) => f())))

const MOBILITY = 'packages/nxt-lift-mobility-script/scripts/verify.ts'

async function setup() {
  // trabalho que altera o script de mobilidade (worktree do nxtapp-vps com mudança pendente)
  const wt = await workTree('mastra', [[MOBILITY, 'import', '// mobilidade 15 min\nimport']])
  cleanups.push(wt.cleanup)
  const works: WorkRef[] = [
    { id: 'w-012', title: 'Mobilidade de 15 min', product: 'weight-training', step: 3, status: 'working', repos: ['mastra'], worktrees: [{ repo: 'mastra', path: wt.dir }] },
    { id: 'w-016', title: 'Preferências de força p/ corredores', product: 'strength-runners', step: 5, status: 'ready-to-validate', repos: ['app'] },
    { id: 'w-001', title: 'Já no ar', product: 'running', step: 7, status: 'published', repos: ['app'] },
  ]
  const t = await testApp(register, works)
  cleanups.push(t.cleanup)
  return t
}

test('Início: um card por produto (sem HYROX) com no ar desde, saúde das perguntas, qualidade e trabalhos com passo', async () => {
  const t = await setup()
  const { status, body } = await t.json<ProductSummary[]>('/api/products')
  assert.equal(status, 200)
  assert.deepEqual(body.map((p) => p.name), ['Musculação', 'Força para Corredores', 'Corrida'])
  assert.ok(!JSON.stringify(body).toLowerCase().includes('hyrox'))
  for (const p of body) {
    assert.ok(!Number.isNaN(Date.parse(p.publishedAt)), `${p.id}: publishedAt`)
    assert.equal(typeof p.health.questions, 'number')
    assert.ok(!('flow' in p), 'o resumo não leva o fluxo')
  }
  const sr = body.find((p) => p.id === 'strength-runners')!
  assert.deepEqual(sr.health, { questions: sr.health.questions, broken: 3, notEditable: 2 })
  assert.deepEqual(sr.works, [{ id: 'w-016', title: 'Preferências de força p/ corredores', step: 5, status: 'ready-to-validate' }])
  assert.deepEqual(body.find((p) => p.id === 'running')!.works, [], 'trabalho já no ar não aparece em andamento')
  const wt = body.find((p) => p.id === 'weight-training')!
  assert.equal(typeof wt.qualityPassRate, 'number')
  assert.match(wt.generatorSummary, /script/)
})

test('fluxo de Musculação: passos em ordem, repo de cada um e workflows do Mastra e do n8n', async () => {
  const t = await setup()
  const { body: p } = await t.json<Product>('/api/products/weight-training')
  assert.equal(p.flow.workflow, 'generate-microcycle-weight-training-free')
  assert.match(p.flow.trigger, /^n8n · nxt-app-weight-training-free-04-microcycle-generate/)
  assert.deepEqual(p.flow.nodes.map((n) => n.id), ['app', 'n8n', 'parse-anamnese', 'gerar-treino-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist', 'cards'])
  for (const n of p.flow.nodes) assert.ok(n.repo && n.tech, `${n.id}: repo e referência técnica`)
})

test('simular "avançado, lesão ativa no ombro, com aquecimento e mobilidade" destaca o ramo Avançado com lesão', async () => {
  const t = await setup()
  const { body: s } = await t.post<Simulation>('/api/products/weight-training/simulate', { scenario: 'wt-adv-ombro' })
  assert.deepEqual(s.path, ['parse-anamnese', 'nxt-lift-advanced-lesao-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist'])
  assert.equal(s.branch, 'Avançado com lesão')
  assert.deepEqual(s.disabled, [])
})

test('cenário sem mobilidade: o passo Mobilidade fica desligado', async () => {
  const t = await setup()
  const { body: s } = await t.post<Simulation>('/api/products/weight-training/simulate', { answers: { skillLevel: 'advanced', injury: 'none' }, flags: { includeWarmup: true } })
  assert.deepEqual(s.disabled, ['aplicar-mobility-script'])
  assert.equal(s.branch, 'Avançado')
  assert.equal((await t.post('/api/products/weight-training/simulate', { scenario: 'nada' })).status, 404)
})

test('trabalho que altera o script de mobilidade: passo Mobilidade e gerador "em alteração" com o trabalho', async () => {
  const t = await setup()
  const { body: p } = await t.json<Product>('/api/products/weight-training')
  const node = (id: string) => p.flow.nodes.find((n) => n.id === id)!
  assert.deepEqual(node('aplicar-mobility-script').touchedBy, ['w-012'])
  assert.equal(node('aplicar-warmup-script').touchedBy, undefined)
  const g = p.generators.find((x) => x.id === 'nxt-lift-mobility-script')!
  assert.equal(g.workId, 'w-012')
  assert.equal(g.kind, 'script')
  assert.match(g.publishedSha, /^[0-9a-f]{7,}$/)
  assert.ok(p.generators.some((x) => x.kind === 'workflow' && x.id === 'generate-microcycle-weight-training-free'))
})

test('testes no ar × trabalho: par pelo pairId, nota pela validação e veredito por cenário', async () => {
  const t = await setup()
  const validated: string[] = []
  t.app.get('/api/runs/:id/validation', (c) => {
    validated.push(c.req.param('id'))
    const rates: Record<string, number> = { 'run-a1': 0.9, 'run-a2': 0.6, 'run-b1': 1 }
    return rates[c.req.param('id')] != null ? c.json({ passRate: rates[c.req.param('id')], expectations: [] }) : c.json({ error: 'ainda está gerando' }, 409)
  })

  const empty = (await t.json<Product>('/api/products/weight-training')).body
  assert.equal(empty.tests.length, empty.scenarios.length, 'uma linha por cenário, mesmo sem run')
  assert.ok(empty.tests.every((r) => !r.main && !r.work && !r.verdict))

  const runs = join(t.dataDir, 'runs')
  await mkdir(runs, { recursive: true })
  const put = (r: Record<string, unknown>) => writeFile(join(runs, `${r.id as string}.json`), JSON.stringify({ product: 'weight-training', input: { product: 'weight-training', semana: 1 }, ...r }))
  // par do Lab (no ar × trabalho) com a nota só na validação da Qualidade
  await put({ id: 'run-a1', status: 'ok', scenarioId: 'wt-adv-ombro', pairId: 'pair-1', compareId: 'cmp-1', source: { kind: 'main' }, createdAt: '2026-10-29T10:00:00Z' })
  await put({ id: 'run-a2', status: 'ok', scenarioId: 'wt-adv-ombro', pairId: 'pair-1', compareId: 'cmp-1', source: { kind: 'worktree', workId: 'w-012' }, workId: 'w-012', verdict: 'piorou', createdAt: '2026-10-29T10:00:01Z' })
  // main avulsa mais nova do mesmo cenário: não desfaz o par
  await put({ id: 'run-a3', status: 'ok', scenarioId: 'wt-adv-ombro', source: { kind: 'main' }, createdAt: '2026-10-29T11:00:00Z' })
  // par ainda gerando
  await put({ id: 'run-b1', status: 'ok', scenarioId: 'wt-ini-3x', pairId: 'pair-2', source: { kind: 'main' }, createdAt: '2026-10-29T10:00:02Z' })
  await put({ id: 'run-b2', status: 'running', scenarioId: 'wt-ini-3x', pairId: 'pair-2', source: { kind: 'worktree', workId: 'w-012' }, workId: 'w-012', createdAt: '2026-10-29T10:00:03Z' })
  // run antigo sem scenarioId, achado pelas respostas, com nota gravada
  const anamnese = { skillLevel: 'advanced', injury: 'none', weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: 'over-60' }
  await put({ id: 'run-c1', source: { kind: 'main' }, input: { product: 'weight-training', anamnese }, passRate: 0.9, createdAt: '2026-10-29T09:00:00Z' })
  const { body: p } = await t.json<Product>('/api/products/weight-training')
  assert.equal(p.testsWorkId, 'w-012', 'o trabalho em aberto do run de trabalho mais novo')
  const row = (id: string) => p.tests.find((r) => r.scenario.id === id)!
  assert.deepEqual(row('wt-adv-ombro').main, { runId: 'run-a1', status: 'ok', score: 0.9, semana: 1 })
  assert.deepEqual(row('wt-adv-ombro').work, { runId: 'run-a2', status: 'ok', score: 0.6, semana: 1, workId: 'w-012' })
  assert.equal(row('wt-adv-ombro').verdict, 'piorou')
  assert.equal(row('wt-ini-3x').verdict, 'pendente')
  assert.equal(row('wt-ini-3x').work?.score, null)
  assert.deepEqual(row('wt-adv-4x').main, { runId: 'run-c1', status: 'ok', score: 0.9 })
  assert.equal(row('wt-adv-4x').verdict, undefined, 'sem run do trabalho não há veredito')
  assert.ok(!validated.includes('run-b2') && !validated.includes('run-c1'), 'não valida run gerando nem run com nota gravada')

  // trabalho que não está em andamento: só a main
  const other = (await t.json<Product>('/api/products/weight-training?workId=w-999')).body
  assert.equal(other.testsWorkId, undefined)
  assert.ok(other.tests.every((r) => !r.work))
})

test('"+ cenário" salvo no Lab entra na lista; "gerar todos" manda um lote por script ao Lab', async () => {
  const t = await setup()
  const presets = [
    { id: 'spec-anamnese', label: 'spec', product: 'weight-training', answers: {}, flags: {}, source: 'spec' },
    { id: 'preset-x', label: 'Iniciante · 4x · com aquecimento', product: 'weight-training', answers: { skillLevel: 'beginner', injury: 'none', weeklyDays: 4 }, flags: { includeWarmup: true }, source: 'saved' },
  ]
  const lab: unknown[] = []
  t.app.get('/api/lab/presets', (c) => c.json(presets.filter((x) => x.product === c.req.query('product'))))
  t.app.get('/api/lab/targets', (c) =>
    c.json(['nxt-lift-beginer-script', 'nxt-lift-intermediate-script', 'nxt-lift-advanced-script', 'nxt-lift-advanced-lesao-script'].map((id) => ({ kind: 'script', id, product: c.req.query('product') }))),
  )
  t.app.post('/api/lab/runs', async (c) => {
    const body = (await c.req.json()) as { batch: { scenarios: string[] } }
    lab.push(body)
    return c.json({ runIds: body.batch.scenarios.flatMap((s) => [`run-${s}-main`, `run-${s}-work`]) }, 202)
  })

  const { body: p } = await t.json<Product>('/api/products/weight-training')
  const saved = p.scenarios.find((s) => s.id === 'preset-x')!
  assert.deepEqual(saved.answers, { skillLevel: 'beginner', injury: 'none', weeklyDays: '4' })
  assert.ok(!p.scenarios.some((s) => s.id === 'spec-anamnese'), 'o exemplo do spec não é cenário do produto')
  assert.ok(p.tests.some((r) => r.scenario.id === 'preset-x'))

  const r = await t.post<{ runIds: string[]; scripts: string[]; workId?: string }>('/api/products/weight-training/tests/run', { workId: 'w-012' })
  assert.equal(r.status, 202)
  assert.equal(r.body.workId, 'w-012')
  const batches = lab as { target: { id: string }; source: { kind: string; workId?: string }; batch: { scenarios: string[]; semanas: number[]; compareWithMain: boolean } }[]
  const of = (script: string) => batches.find((b) => b.target.id === script)?.batch.scenarios
  assert.deepEqual(of('nxt-lift-advanced-lesao-script'), ['wt-adv-ombro', 'wt-adv-joelho'])
  assert.deepEqual(of('nxt-lift-beginer-script'), ['wt-ini-3x', 'wt-ini-curada', 'preset-x'])
  assert.ok(batches.every((b) => b.batch.compareWithMain && b.source.kind === 'worktree' && b.source.workId === 'w-012' && b.batch.semanas[0] === 1))
  assert.equal(r.body.runIds.length, 2 * p.scenarios.length)

  // sem trabalho: só a main; trabalho de outro produto é recusado
  lab.length = 0
  assert.equal((await t.post('/api/products/weight-training/tests/run', {})).status, 202)
  assert.ok(batches.every((b) => !b.batch.compareWithMain && b.source.kind === 'main'))
  assert.equal((await t.post('/api/products/weight-training/tests/run', { workId: 'w-016' })).status, 400)
})

test('"gerar todos" com semana ou ciclo: Lab real (runner falso) recusa a S6 do intermediário e gera S1…SN de cada gerador', async () => {
  const t = await setup()
  const scripts = ['nxt-lift-beginer-script', 'nxt-lift-intermediate-script', 'nxt-lift-advanced-script', 'nxt-lift-advanced-lesao-script']
  const targets: TargetOption[] = scripts.map((id) => ({ kind: 'script', id, label: id, group: 'g', addons: true, product: 'weight-training' }))
  t.app.get('/api/lab/presets', (c) => c.json([]))
  t.app.get('/api/lab/targets', (c) => c.json(targets))
  const store = new LabStore(t.dataDir) // a aba lê os runs de DATA_DIR/runs
  const lab = new Lab({
    store,
    queue: new Queue(4),
    main: { app: '/a', mastra: '/m', agents: '/g' },
    dataDir: t.dataDir,
    get: async <T>(path: string) => (await t.json<T>(path)).body,
    runners: { script: periodizedRunner(), mastra: periodizedRunner() },
    listTargets: async () => targets,
    rules: fakeRules,
    plan: fakePlan,
    today: () => '2026-10-31',
  })
  const pending: Promise<unknown>[] = []
  t.app.post('/api/lab/runs', async (c) => {
    try {
      const { done, ...ids } = await lab.generate((await c.req.json()) as GenerateRequest)
      pending.push(done)
      return c.json(ids, 202)
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof LabError ? (e.status as 400) : 422)
    }
  })

  // uma semana do ciclo: a S6 não existe no intermediário (recusada com o motivo), os outros geram
  const s6 = await t.post<{ runIds: string[]; errors?: string[]; semanas?: number[] }>('/api/products/weight-training/tests/run', { semanas: [6] })
  assert.equal(s6.status, 202)
  assert.deepEqual(s6.body.semanas, [6])
  assert.equal(s6.body.errors?.length, 1)
  assert.match(s6.body.errors![0], /^nxt-lift-intermediate-script: o ciclo do intermediário tem 5 semanas \(pedido: S6\)/)
  await Promise.all(pending)
  assert.ok((await store.listRuns()).every((r) => r.input.semana === 6 && r.target.id !== 'nxt-lift-intermediate-script'))
  // todos recusados → 400
  const s7 = await t.post<{ error: string }>('/api/products/weight-training/tests/run', { semanas: [7] })
  assert.equal(s7.status, 400)
  assert.match(s7.body.error, /o ciclo do iniciante tem 6 semanas/)

  // ciclo completo de cada gerador: um ciclo por cenário, S1…SN do gerador do cenário
  const cyc = await t.post<{ runIds: string[]; cycleIds: string[]; errors?: string[] }>('/api/products/weight-training/tests/run', { cycle: true })
  assert.equal(cyc.status, 202, JSON.stringify(cyc.body))
  assert.equal(cyc.body.errors, undefined)
  await Promise.all(pending)
  const cycles = await Promise.all(cyc.body.cycleIds.map((id) => store.getCycle(id)))
  const p = (await t.json<Product>('/api/products/weight-training')).body
  assert.equal(cycles.length, p.scenarios.length)
  const weeksOf = (scenario: string) => Object.keys(cycles.find((c) => c?.scenarioId === scenario)!.runs).length
  assert.equal(weeksOf('wt-ini-3x'), 6)
  assert.equal(weeksOf('wt-int-mob'), 5)
  assert.equal(weeksOf('wt-adv-4x'), 6)
  assert.equal(cyc.body.runIds.length, cycles.reduce((n, c) => n + Object.keys(c!.runs).length, 0))
  // a aba mostra o resultado por cenário e semana (lote do ciclo)
  const row = p.tests.find((r) => r.scenario.id === 'wt-int-mob')!
  assert.deepEqual(row.weeks?.map((w) => w.semana), [1, 2, 3, 4, 5])
  assert.equal(row.cycleId, cycles.find((c) => c?.scenarioId === 'wt-int-mob')!.id)
})

test('produto desconhecido → 404', async () => {
  const t = await setup()
  assert.equal((await t.json('/api/products/hyrox')).status, 404)
})

// Cenário: "Produto em andamento no Início"
test('Início: produto que só existe num trabalho novo-produto aparece em andamento (nunca no ar) e fora do card da família base', async () => {
  const novo = { id: 'w-030', title: 'Produto novo: Kettlebell em Casa', product: 'weight-training', kind: 'novo-produto', step: 2, status: 'working', repos: ['agents', 'mastra', 'app'], newProduct: { name: 'Kettlebell em Casa', slug: 'kettlebell-home', modality: 'Musculação em casa', baseFamily: 'nxt-lift' } } as WorkRef
  const t = await testApp(register, [novo, { id: 'w-031', title: 'Ajuste', product: 'weight-training', step: 3, status: 'working', repos: [] }])
  cleanups.push(t.cleanup)
  const { status, body } = await t.json<(Omit<ProductSummary, 'id'> & { id: string; status: string; workId?: string })[]>('/api/products')
  assert.equal(status, 200)
  const kb = body.find((p) => p.id === 'kettlebell-home')!
  assert.equal(kb.status, 'em-andamento')
  assert.equal(kb.workId, 'w-030')
  assert.equal(kb.name, 'Kettlebell em Casa')
  assert.ok(!Object.hasOwn(kb, 'publishedAt'), 'sem data de no ar')
  assert.deepEqual(kb.works, [{ id: 'w-030', title: 'Produto novo: Kettlebell em Casa', step: 2, status: 'working' }])
  assert.deepEqual(body.filter((p) => p.id !== 'kettlebell-home').map((p) => p.status), ['no-ar', 'no-ar', 'no-ar'])
  assert.deepEqual(body.find((p) => p.id === 'weight-training')!.works.map((w) => w.id), ['w-031'], 'o novo-produto não entra no card da família base')
})
