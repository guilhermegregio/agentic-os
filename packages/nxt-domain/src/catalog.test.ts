import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog } from './catalog.js'
import { fixtureRoots } from './test-fixtures.js'

test('catálogo: skills, agents, workflows, scripts, modalidades e matriz', async () => {
  const c = await catalog(fixtureRoots)
  assert.deepEqual(
    c.skills.map((s) => [s.name, s.evals, s.passRate.last]),
    [
      ['nxt-lift-iniciante', 3, 0.94],
      ['nxt-lift-mobility', 2, 1],
      ['nxt-run', 1, 0.81],
    ],
  )
  assert.deepEqual(c.agents.map((a) => [a.export, a.skillName]), [['inicianteAgent', 'nxt-lift-iniciante'], ['mobilityAgent', 'nxt-lift-mobility']])
  assert.ok(c.workflows.some((w) => w.id === 'treino-completo'))
  assert.deepEqual(c.scripts.map((s) => [s.name, s.skill, s.hasVerify]), [
    ['nxt-lift-beginer-script', 'nxt-lift-iniciante', true],
    ['nxt-lift-mobility-script', 'nxt-lift-mobility', true],
    ['nxt-run-script', 'nxt-run', true],
    ['nxt-strength-runners-script', null, false],
  ])
  assert.deepEqual(c.modalities.map((m) => [m.product, m.anamnese, m.n8n]), [
    ['weight-training', 'weightTrainingCatalogs', true],
    ['strength-runners', 'strengthRunnersCatalogs', true],
    ['running', 'runningObjetivoOptions', true],
  ])
  const wt = c.matrix.find((m) => m.product === 'weight-training')!
  assert.equal(wt.workflow, 'generate-microcycle-weight-training-free')
  assert.deepEqual(wt.scripts, ['nxt-lift-beginer-script', 'nxt-lift-mobility-script'])
  assert.deepEqual(wt.skills, ['nxt-lift-iniciante', 'nxt-lift-mobility'])
  assert.deepEqual(wt.agents, ['inicianteAgent', 'mobilityAgent'])
  assert.deepEqual(c.matrix.find((m) => m.product === 'running')!.skills, ['nxt-run'])
})
