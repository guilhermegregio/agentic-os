import assert from 'node:assert/strict'
import { test } from 'node:test'
import { snapshot } from './extract.js'
import { compareQuestions, questions, questionsHealth } from './questions.js'
import { fixtureRoots, variant } from './test-fixtures.js'
import type { Question } from './types.js'

const snap = snapshot(fixtureRoots)
const byKey = (qs: Question[]) => Object.fromEntries(qs.map((q) => [q.key, q]))

test('musculação: perguntas na ordem do form, com opções do catálogo e texto que o aluno lê', async () => {
  const qs = await questions('weight-training', fixtureRoots, { snapshot: await snap })
  assert.deepEqual(
    qs.map((q) => q.key),
    ['trainingGoal', 'primaryFocus', 'skillLevel', 'injury', 'jointLimitation', 'weeklyDays', 'availableDays', 'sessionTime', 'startDate'],
  )
  const q = byKey(qs)
  assert.equal(q.trainingGoal.title, 'Qual seu objetivo principal?')
  assert.equal(q.trainingGoal.section, 'Objetivos')
  assert.deepEqual(q.trainingGoal.options.map((o) => o.value), ['hypertrophy', 'max-strength'])
  assert.equal(q.jointLimitation.kind, 'multi')
  assert.equal(q.availableDays.kind, 'multi')
  assert.equal(q.startDate.kind, 'date')
})

test('musculação: trainingGoal é descartado pelo Mastra e não muda o treino — sem contar como desencontro', async () => {
  const q = byKey(await questions('weight-training', fixtureRoots, { snapshot: await snap }))
  assert.equal(q.trainingGoal.surfaces.mastra.state, 'n/a')
  assert.equal(q.trainingGoal.surfaces.gerador.state, 'n/a')
  assert.equal(q.trainingGoal.surfaces.gerador.text, 'Não muda o treino')
  assert.equal(q.skillLevel.surfaces.gerador.state, 'ok')
  assert.equal(q.weeklyDays.surfaces.gerador.state, 'n/a', 'mapAnamnese usa availableDays.length, não weeklyDays')
  assert.equal(q.skillLevel.surfaces.resumo.text, 'Aparece como “Nível”')
  assert.equal(questionsHealth(Object.values(q)).broken, 0)
})

test('força p/ corredores: preferências com listas de musculação, resumo com código cru e perguntas não editáveis', async () => {
  const qs = await questions('strength-runners', fixtureRoots, { snapshot: await snap })
  const q = byKey(qs)
  assert.equal(q.trainingGoal.surfaces.preferencias.state, 'diff')
  assert.match(q.trainingGoal.surfaces.preferencias.text, /faltam performance, endurance · sobram hypertrophy, max-strength/)
  assert.match(q.trainingGoal.surfaces.preferencias.ref!, /STRENGTH_RUNNERS_PREFERENCES_CATALOG usa trainingGoalStrengthOptions/)
  assert.equal(q.primaryFocus.surfaces.preferencias.state, 'diff')
  assert.equal(q.primaryFocus.surfaces.resumo.state, 'diff')
  assert.match(q.primaryFocus.surfaces.resumo.text, /mostra o código cru para athlete/)
  assert.equal(q.primaryFocus.surfaces.mastra.state, 'free')
  // a condição esconde a pergunta para lesão curada, mas o mapper usa nesse caso
  assert.equal(q.jointLimitation.surfaces.preferencias.state, 'diff')
  assert.match(q.jointLimitation.surfaces.preferencias.text, /healed/)
  assert.equal(q.weeklyDays.surfaces.preferencias.state, 'ok')
  assert.equal(q.hasCompetition.kind, 'boolean')
  const missing = qs.filter((x) => x.surfaces.preferencias.state === 'missing').map((x) => x.key)
  assert.deepEqual(missing, ['pliometryExperience', 'hasCompetition'])
  assert.equal(q.pliometryExperience.surfaces.preferencias.text, 'Não aparece — o aluno não consegue alterar depois')
  assert.deepEqual(questionsHealth(qs), { questions: qs.length, broken: 3, notEditable: 2 })
})

test('corrida: passos do RunningAnamneseForm, data da prova aninhada e teste fora das preferências', async () => {
  const qs = await questions('running', fixtureRoots, { snapshot: await snap })
  const q = byKey(qs)
  assert.deepEqual(Object.keys(q), ['objetivo', 'frequencia', 'modo', 'dataProva', 'teste'])
  assert.deepEqual(q.frequencia.options.map((o) => o.value), ['2', '3', '4'])
  assert.equal(q.frequencia.surfaces.mastra.state, 'ok')
  assert.equal(q.frequencia.surfaces.resumo.state, 'ok')
  assert.equal(q.objetivo.surfaces.resumo.text, 'Aparece como “Objetivo”')
  assert.equal(q.objetivo.surfaces.gerador.state, 'ok')
  assert.equal(q.dataProva.kind, 'date')
  assert.equal(q.teste.surfaces.preferencias.state, 'missing')
  assert.deepEqual(q.teste.options.map((o) => o.value), ['mile', 'cooper'])
})

test('trabalho que adiciona "punho" só na anamnese: opção nova e Mastra desencontrado; a main não tem a opção', async () => {
  const work = await variant('app', {
    'packages/anamnese-core/src/domain/anamnese-options.ts': ['{ id: "spine", label: "Coluna" },', '{ id: "spine", label: "Coluna" },\n  { id: "wrist", label: "Punho" },'],
  })
  try {
    const roots = { ...fixtureRoots, app: work.dir }
    const base = await questions('weight-training', fixtureRoots, { snapshot: await snap })
    const mine = await questions('weight-training', roots)
    const cmp = byKey(compareQuestions(base, mine))
    assert.equal(cmp.jointLimitation.change, 'changed')
    assert.deepEqual(cmp.jointLimitation.options.find((o) => o.value === 'wrist')?.change, 'added')
    assert.equal(cmp.jointLimitation.surfaces.mastra.state, 'diff')
    assert.match(cmp.jointLimitation.surfaces.mastra.text, /Rejeita wrist/)
    assert.ok(!byKey(base).jointLimitation.options.some((o) => o.value === 'wrist'))
  } finally {
    await work.cleanup()
  }
})
