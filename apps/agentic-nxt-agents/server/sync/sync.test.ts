import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import type { Question } from '@agentic-os/nxt-domain'
import type { QuestionsReport } from './questions.js'
import { register, type SyncReport } from './routes.js'
import { fixtureRoots, testApp, treeHash, workTree } from './test-kit.js'
import type { WorkRef } from './works.js'

const byKey = (qs: Question[]) => Object.fromEntries(qs.map((q) => [q.key, q]))

// Força p/ Corredores com as listas certas nas preferências (a correção do drift plantado).
const SR_PREFS = 'apps/white-label/src/plan/domain/preferences-catalog.ts'
const fixSrPrefs: [string, string, string][] = [
  [
    SR_PREFS,
    '    trainingGoalStrengthOptions,\n    primaryFocusStrengthOptions,\n    weeklyDaysOptions: strengthRunnersWeeklyDaysOptions,',
    '    trainingGoalStrengthOptions: trainingGoalRunningOptions,\n    primaryFocusStrengthOptions: primaryFocusRunningOptions,\n    weeklyDaysOptions: strengthRunnersWeeklyDaysOptions,',
  ],
  [SR_PREFS, '  trainingGoalStrengthOptions,\n', '  trainingGoalStrengthOptions,\n  trainingGoalRunningOptions,\n  primaryFocusRunningOptions,\n'],
]

const cleanups: (() => Promise<unknown>)[] = []
after(() => Promise.all(cleanups.map((f) => f())))

test('checagens: as 8 com o shape do front, matriz do catálogo e os problemas conhecidos em vermelho', async () => {
  const t = await testApp(register)
  cleanups.push(t.cleanup)
  const { status, body } = await t.json<SyncReport>('/api/sync')
  assert.equal(status, 200)
  assert.equal(body.root, 'main')
  assert.deepEqual(body.checks.map((c) => c.id), ['anamnese-vocab', 'preferences-vocab', 'skill-bundle', 'skill-vs-script', 'output-schema', 'verify-paths', 'rules-parity', 'cycle-weeks'])
  const red = body.checks.filter((c) => !c.ok).map((c) => c.id)
  for (const id of ['skill-bundle', 'verify-paths', 'preferences-vocab']) assert.ok(red.includes(id as never), `${id} deveria estar vermelho`)
  const get = (id: string) => body.checks.find((c) => c.id === id)!
  assert.match(get('skill-bundle').summary, /nxt-lift-iniciante\.skill difere entre nxt-training-agents e nxtapp-vps/)
  assert.match(get('verify-paths').summary, /grade_runs\.py que não existe/)
  assert.match(get('preferences-vocab').summary, /Força para Corredores/)
  assert.deepEqual(body.matrix.map((m) => m.product), ['weight-training', 'strength-runners', 'running'])
  assert.ok(!JSON.stringify(body.matrix).includes('hyrox'))
})

test('rodar e re-rodar as checagens não altera nenhum arquivo dos repos', async () => {
  const before = await Promise.all(Object.values(fixtureRoots).map(treeHash))
  const t = await testApp(register)
  cleanups.push(t.cleanup)
  await t.json('/api/sync')
  assert.equal((await t.post<SyncReport>('/api/sync/refresh', {})).status, 200)
  await t.json('/api/sync/questions/strength-runners')
  assert.deepEqual(await Promise.all(Object.values(fixtureRoots).map(treeHash)), before)
})

test('abrir trabalho de sync: cria pela API de Trabalhos com o contexto e os repos; depois só mostra o link', async () => {
  const t = await testApp(register)
  cleanups.push(t.cleanup)
  const first = await t.post<{ workId: string; existing: boolean }>('/api/sync/works', { check: 'skill-bundle' })
  assert.equal(first.status, 201)
  assert.deepEqual(first.body, { workId: 'w-101', existing: false })
  assert.equal(t.posted.length, 1)
  const sent = t.posted[0]
  assert.equal(sent.kind, 'sync')
  assert.deepEqual(sent.repos, ['mastra', 'agents'])
  assert.match(sent.title, /Skill empacotada/)
  assert.match(sent.context, /nxt-lift-iniciante\.skill difere/)
  assert.match(sent.context, /Repos afetados: nxtapp-vps, nxt-training-agents/)
  assert.equal(sent.about, 'sync:skill-bundle')

  const again = await t.post<{ workId: string; existing: boolean }>('/api/sync/works', { check: 'skill-bundle' })
  assert.deepEqual(again.body, { workId: 'w-101', existing: true })
  assert.equal(t.posted.length, 1, 'não cria outro trabalho para o mesmo problema')
  const { body } = await t.json<SyncReport>('/api/sync')
  assert.equal(body.checks.find((c) => c.id === 'skill-bundle')!.openWorkId, 'w-101')

  const prefs = await t.post<{ workId: string }>('/api/sync/works', { check: 'preferences-vocab' })
  assert.equal(prefs.status, 201)
  assert.deepEqual(t.posted[1].repos, ['app'])
  assert.equal(t.posted[1].product, 'strength-runners')
})

test('abrir trabalho: checagem ok ou desconhecida é recusada', async () => {
  const t = await testApp(register)
  cleanups.push(t.cleanup)
  assert.equal((await t.post('/api/sync/works', { check: 'anamnese-vocab' })).status, 409)
  assert.equal((await t.post('/api/sync/works', { check: 'nada' })).status, 400)
  assert.equal(t.posted.length, 0)
})

test('perguntas no ar: Força p/ Corredores com Objetivo e Foco desencontrados e não editáveis', async () => {
  const t = await testApp(register)
  cleanups.push(t.cleanup)
  const { body } = await t.json<QuestionsReport>('/api/sync/questions/strength-runners')
  assert.deepEqual(body.versions, [{ id: 'main', label: 'no ar (main)' }])
  const q = byKey(body.questions)
  assert.equal(q.trainingGoal.surfaces.preferencias.state, 'diff')
  assert.equal(q.primaryFocus.surfaces.preferencias.state, 'diff')
  assert.match(q.primaryFocus.surfaces.resumo.text, /código cru/)
  assert.equal(q.pliometryExperience.surfaces.preferencias.state, 'missing')
  assert.equal((await t.json('/api/sync/questions/hyrox')).status, 404)
})

test('perguntas de um trabalho com a correção: a mesma tela mostra pareado e a main segue desencontrada', async () => {
  const wt = await workTree('app', fixSrPrefs)
  cleanups.push(wt.cleanup)
  const works: WorkRef[] = [{ id: 'w-016', title: 'Preferências de força p/ corredores', product: 'strength-runners', step: 3, kind: 'sync', repos: ['app'], worktrees: [{ repo: 'app', path: wt.dir }] }]
  const t = await testApp(register, works)
  cleanups.push(t.cleanup)
  const { body } = await t.json<QuestionsReport>('/api/sync/questions/strength-runners?version=w-016')
  assert.deepEqual(body.versions.map((v) => v.id), ['main', 'w-016'], 'o trabalho mexe nas preferências')
  const q = byKey(body.questions)
  assert.equal(q.trainingGoal.surfaces.preferencias.state, 'ok')
  assert.equal(q.primaryFocus.surfaces.preferencias.state, 'ok')
  assert.equal(q.trainingGoal.change, 'changed')
  const main = byKey((await t.json<QuestionsReport>('/api/sync/questions/strength-runners?version=main')).body.questions)
  assert.equal(main.trainingGoal.surfaces.preferencias.state, 'diff')
  assert.equal((await t.json('/api/sync/questions/strength-runners?version=w-999')).status, 404)
})

test('trabalho que adiciona "punho" só na anamnese: opção nova, Mastra desencontrado; a main não tem', async () => {
  const wt = await workTree('app', [
    ['packages/anamnese-core/src/domain/anamnese-options.ts', '{ id: "spine", label: "Coluna" },', '{ id: "spine", label: "Coluna" },\n  { id: "wrist", label: "Punho" },'],
  ])
  cleanups.push(wt.cleanup)
  const works: WorkRef[] = [{ id: 'w-013', title: 'Punho na limitação articular', product: 'weight-training', step: 3, kind: 'anamnese', repos: ['app'], worktrees: [{ repo: 'app', path: wt.dir }] }]
  const t = await testApp(register, works)
  cleanups.push(t.cleanup)
  const q = byKey((await t.json<QuestionsReport>('/api/sync/questions/weight-training?version=w-013')).body.questions)
  assert.equal(q.jointLimitation.options.find((o) => o.value === 'wrist')?.change, 'added')
  assert.equal(q.jointLimitation.surfaces.mastra.state, 'diff')
  const main = byKey((await t.json<QuestionsReport>('/api/sync/questions/weight-training')).body.questions)
  assert.ok(!main.jointLimitation.options.some((o) => o.value === 'wrist'))
})

test('checagens na raiz de um trabalho (?root=) e trabalho inexistente', async () => {
  const wt = await workTree('app', fixSrPrefs)
  cleanups.push(wt.cleanup)
  const t = await testApp(register, [{ id: 'w-016', title: 'x', product: 'strength-runners', step: 3, worktrees: [{ repo: 'app', path: wt.dir }] }])
  cleanups.push(t.cleanup)
  const { body } = await t.json<SyncReport>('/api/sync?root=w-016')
  assert.equal(body.root, 'w-016')
  assert.doesNotMatch(body.checks.find((c) => c.id === 'preferences-vocab')!.details.join('\n'), /trainingGoal \(preferências\)/)
  assert.equal((await t.json('/api/sync?root=w-404')).status, 404)
})
