// Smoke contra os repos NXT reais (main em ~/code). Só roda com NXT_REAL=1; confere que
// nada foi escrito neles (o `git status` antes e depois tem que ser o mesmo).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runDriftChecks } from './drift/index.js'
import { flow, routingDrift } from './flows.js'
import { questions } from './questions.js'
import { defaultRoots, gitInfos } from './registry.js'
import { snapshot } from './extract.js'
import { PRODUCT_IDS } from './products.js'

const real = process.env.NXT_REAL === '1'
const roots = defaultRoots(process.env.NXT_CODE_DIR ?? join(homedir(), 'code'))

test('smoke real: drift, perguntas e fluxo na main sem escrever nos repos', { skip: !real && 'defina NXT_REAL=1 para rodar contra os repos reais' }, async () => {
  const before = await gitInfos(roots)
  try {
    const checks = await runDriftChecks(roots)
    const red = checks.filter((c) => !c.ok).map((c) => c.id)
    for (const id of ['skill-bundle', 'verify-paths', 'preferences-vocab']) assert.ok(red.includes(id as never), `${id} deveria estar vermelho: ${red.join(', ')}`)
    assert.match(checks.find((c) => c.id === 'skill-bundle')!.summary, /nxt-lift-iniciante\.skill/)

    const snap = await snapshot(roots)
    const sr = await questions('strength-runners', roots, { snapshot: snap })
    const k = (key: string) => sr.find((q) => q.key === key)!
    assert.equal(k('trainingGoal').surfaces.preferencias.state, 'diff')
    assert.equal(k('primaryFocus').surfaces.preferencias.state, 'diff')
    assert.equal(sr.filter((q) => q.surfaces.preferencias.state === 'missing').length, 10)
    const wt = await questions('weight-training', roots, { snapshot: snap })
    assert.equal(wt.find((q) => q.key === 'trainingGoal')!.surfaces.mastra.state, 'n/a')

    const f = await flow('weight-training', roots)
    const steps = f.nodes.filter((n) => n.repo === 'mastra')
    assert.deepEqual(steps.map((n) => n.id), ['parse-anamnese', 'gerar-treino-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist'])
    assert.equal(steps[1].branches?.length, 6)
    // quebra se o dispatch real (microcycle-generator / LEVEL_MAP / modo) mudar
    for (const p of PRODUCT_IDS) assert.deepEqual((await routingDrift(p, roots.mastra)).mismatches, [], p)
  } finally {
    const after = await gitInfos(roots)
    for (const r of ['app', 'mastra', 'agents'] as const) assert.deepEqual(after[r].changes, before[r].changes, `${r}: git status mudou durante o smoke`)
  }
})
