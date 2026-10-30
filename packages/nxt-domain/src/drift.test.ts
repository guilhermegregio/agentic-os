import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { DRIFT_CHECK_IDS, graderPaths, runDriftChecks, tsTypeFields } from './drift/index.js'
import { fixtureRoots } from './test-fixtures.js'

const checks = runDriftChecks(fixtureRoots)
const get = async (id: string) => (await checks).find((c) => c.id === id)!

test('roda as 6 checagens com o shape do front', async () => {
  const all = await checks
  assert.deepEqual(all.map((c) => c.id), DRIFT_CHECK_IDS)
  for (const c of all) {
    assert.equal(typeof c.title, 'string')
    assert.equal(typeof c.summary, 'string')
    assert.ok(Array.isArray(c.details))
    assert.ok(!Number.isNaN(Date.parse(c.checkedAt)))
  }
})

test('anamnese-vocab: tudo aceito; o que só o Mastra aceita vira detalhe', async () => {
  const c = await get('anamnese-vocab')
  assert.equal(c.ok, true, c.details.join('\n'))
  assert.ok(c.details.some((d) => /skillLevel: só o Mastra aceita elite/.test(d)))
})

test('preferences-vocab: Força p/ Corredores com opções de musculação fica vermelho', async () => {
  const c = await get('preferences-vocab')
  assert.equal(c.ok, false)
  assert.equal(c.product, 'strength-runners')
  assert.match(c.summary, /Força para Corredores: trainingGoal, primaryFocus/)
  assert.ok(c.details.some((d) => /primaryFocus \(resumo\): .*código cru/.test(d)))
})

test('skill-bundle: nxt-lift-iniciante.skill difere entre agents/dist e mastra/specs', async () => {
  const c = await get('skill-bundle')
  assert.equal(c.ok, false)
  assert.match(c.summary, /^nxt-lift-iniciante\.skill difere/)
  assert.ok(c.details.includes('1 skill(s) batem'))
  assert.ok(c.details.some((d) => /só em nxt-training-agents\/dist: nxt-hyrox-workout-format\.skill/.test(d)))
})

test('skill-vs-script: cada script com skill avaliada e verify', async () => {
  const c = await get('skill-vs-script')
  assert.equal(c.ok, true, c.details.join('\n'))
  assert.ok(c.details.some((d) => d.startsWith('nxt-lift-beginer-script ↔ nxt-lift-iniciante: skill 94%')))
  assert.ok(c.details.some((d) => d.startsWith('nxt-strength-runners-script: não reimplementa skill')))
})

test('output-schema: instructions × notes dos cards fica vermelho; tipos e campos não lidos são aviso', async () => {
  const c = await get('output-schema')
  assert.equal(c.ok, false, c.details.join('\n'))
  assert.ok(c.details.includes('exercise.instructions: o Mastra manda em `instructions`, os cards leem `notes` — as instruções do exercício não aparecem no card'))
  assert.ok(c.details.includes('aviso: exercise.pse: Mastra manda string, o app espera number'))
  // a fixture do Mastra não tem o treino-parser: a prova da técnica vira só aviso
  assert.ok(c.details.some((d) => /^aviso: .*treino-parser\.ts não encontrado/.test(d)))
})

test('verify-paths: grader inexistente fica vermelho; o que existe e o sem grader passam', async () => {
  const c = await get('verify-paths')
  assert.equal(c.ok, false)
  assert.equal(c.summary, '1 script(s) apontam para um grade_runs.py que não existe')
  assert.match(c.details[0], /^nxt-lift-beginer-script\/scripts\/verify\.ts: GRADER → packages\/nxt-lift-iniciante\/scripts\/grade_runs\.py não existe$/)
  assert.ok(c.details.some((d) => /nxt-lift-mobility-script: GRADER → .*\(existe\)/.test(d)))
  assert.ok(c.details.includes('nxt-run-script: verify sem grader externo'))
})

test('graderPaths e tsTypeFields', () => {
  const src = "const HERE = dirname(fileURLToPath(import.meta.url));\nconst PKG = resolve(HERE, '..');\nconst GRADER = resolve(PKG, '..', 'x', 'grade_runs.py');"
  assert.deepEqual(graderPaths(src, '/r/packages/p/scripts/verify.ts'), [{ name: 'GRADER', path: join('/r/packages/x/grade_runs.py'), expr: "resolve(PKG, '..', 'x', 'grade_runs.py')" }])
  assert.deepEqual(tsTypeFields('export type T = {\n  a?: number | string;\n  b: string;\n};', 'T'), { a: { optional: true, type: 'number | string' }, b: { optional: false, type: 'string' } })
})
