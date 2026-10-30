import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Simulation } from '@agentic-os/nxt-domain'
import { testApp, workTree } from '../sync/test-kit.js'
import type { WorkRef } from '../sync/works.js'
import type { Product, ProductSummary } from './build.js'
import { register } from './routes.js'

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

test('testes no ar × trabalho lidos dos runs do Lab; vazio sem runs com nota', async () => {
  const t = await setup()
  assert.deepEqual((await t.json<Product>('/api/products/weight-training')).body.tests, [])

  const t2 = await setup()
  const runs = join(t2.dataDir, 'runs')
  await mkdir(runs, { recursive: true })
  const anamnese = { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'], weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: 'over-60' }
  const input = { product: 'weight-training', anamnese, includeWarmup: true, includeMobility: true }
  await writeFile(join(runs, 'run-1.json'), JSON.stringify({ id: 'run-1', source: { kind: 'main' }, input, passRate: 0.81, createdAt: '2026-10-29T10:00:00Z' }))
  await writeFile(join(runs, 'run-2.json'), JSON.stringify({ id: 'run-2', source: { kind: 'worktree', workId: 'w-012' }, input, passRate: 0.94, createdAt: '2026-10-29T10:01:00Z' }))
  await writeFile(join(runs, 'run-3.json'), JSON.stringify({ id: 'run-3', source: { kind: 'main' }, scenarioId: 'wt-ini-3x', input: { product: 'weight-training' }, createdAt: '2026-10-29T10:02:00Z' }))
  const { body: p } = await t2.json<Product>('/api/products/weight-training')
  assert.deepEqual(
    p.tests.map((r) => ({ id: r.scenario.id, main: r.main, work: r.work })),
    [{ id: 'wt-adv-ombro', main: { runId: 'run-1', score: 0.81 }, work: { runId: 'run-2', score: 0.94, workId: 'w-012' } }],
  )
})

test('produto desconhecido → 404', async () => {
  const t = await setup()
  assert.equal((await t.json('/api/products/hyrox')).status, 404)
})
