import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flow, LIFT_DISPATCH, parseLiftDispatch, routingDrift, simulate } from './flows.js'
import { MASTRA } from './products.js'
import { read } from './source.js'
import { fixtureRoots, variant } from './test-fixtures.js'

test('musculação: n8n → steps da cadeia .then() em ordem, 6 ramos e add-ons condicionais', async () => {
  const f = await flow('weight-training', fixtureRoots)
  assert.equal(f.workflow, 'generate-microcycle-weight-training-free')
  assert.equal(f.trigger, 'n8n · nxt-app-weight-training-free-04-microcycle-generate')
  assert.equal(f.note, undefined)
  const mastra = f.nodes.filter((n) => n.repo === 'mastra')
  assert.deepEqual(mastra.map((n) => n.id), ['parse-anamnese', 'gerar-treino-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist'])
  const gerar = mastra[1]
  assert.equal(gerar.kind, 'branch')
  assert.equal(gerar.branches?.length, 6)
  assert.deepEqual(gerar.branches?.find((b) => b.label === 'Avançado com lesão'), {
    label: 'Avançado com lesão',
    target: 'nxt-lift-advanced-lesao-script',
    when: { skillLevel: ['advanced'], injury: ['active'] },
  })
  assert.equal(mastra[2].onlyIf, 'includeWarmup')
  assert.equal(mastra[3].onlyIf, 'includeMobility')
  assert.deepEqual([f.nodes[0].id, f.nodes[1].id, f.nodes.at(-1)!.id], ['app', 'n8n', 'cards'])
})

test('simular: avançado com lesão no ombro, aquecimento e mobilidade; sem mobilidade o add-on sai', async () => {
  const f = await flow('weight-training', fixtureRoots)
  const s = simulate(f, { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'] }, { includeWarmup: true, includeMobility: true })
  assert.deepEqual(s.path, ['parse-anamnese', 'nxt-lift-advanced-lesao-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist'])
  assert.equal(s.branch, 'Avançado com lesão')
  const sem = simulate(f, { skillLevel: 'beginner', injury: 'none' }, { includeWarmup: true })
  assert.deepEqual(sem.disabled, ['aplicar-mobility-script'])
  assert.equal(sem.branch, 'Iniciante')
})

test('força p/ corredores e corrida: um script, ramos por nível e por modo', async () => {
  const sr = await flow('strength-runners', fixtureRoots)
  assert.equal(sr.trigger, 'n8n · nxt-app-strength-runners-v2-04-microcycle-generate')
  const g = sr.nodes.find((n) => n.kind === 'branch')!
  assert.deepEqual(g.branches?.map((b) => b.when.skillLevel), [['beginner'], ['intermediate'], ['advanced', 'elite']])
  assert.equal(simulate(sr, { skillLevel: 'elite' }).path[1], 'nxt-strength-runners-script · avancado')
  const run = await flow('running', fixtureRoots)
  assert.deepEqual(run.nodes.filter((n) => n.repo === 'mastra').map((n) => n.id), ['gerar-treino-running-script', 'persist'])
  assert.equal(simulate(run, { modo: 'prova' }).branch, 'Modo prova')
})

test('dispatch: o declarado bate com o microcycle-generator; mudar o código acusa divergência', async () => {
  assert.deepEqual(parseLiftDispatch((await read(fixtureRoots.mastra, MASTRA.generator))!), LIFT_DISPATCH)
  for (const p of ['weight-training', 'strength-runners', 'running'] as const) assert.deepEqual((await routingDrift(p, fixtureRoots.mastra)).mismatches, [])
  const changed = await variant('mastra', { [MASTRA.generator]: ["'avancado-lesao': (i) => renAdvLesao(genAdvLesao(", "'avancado-lesao': (i) => renAdv(genAdv("] })
  try {
    const d = await routingDrift('weight-training', changed.dir)
    assert.deepEqual(d.mismatches, ['dispatch avancado-lesao: declarado nxt-lift-advanced-lesao-script ≠ código nxt-lift-advanced-script'])
    assert.match((await flow('weight-training', { ...fixtureRoots, mastra: changed.dir })).note ?? '', /roteamento declarado divergiu/)
  } finally {
    await changed.cleanup()
  }
})
