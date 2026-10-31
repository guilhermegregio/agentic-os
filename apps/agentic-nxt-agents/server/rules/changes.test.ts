// Validação de `RuleChange[]` contra a regra da main, resumo antes → depois, checklist de
// cópias e diferença main × worktree — tudo puro, sem repo.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProductRules } from '@agentic-os/nxt-domain'
import { copyChecklist, diffRules, divergencesOf, findRule, previewChangeSet, validateChanges } from './changes.js'
import type { GeneratorRules } from './types.js'

/** Intermediário com ciclo de 5 semanas (a regra real do intermediário). */
const inter: ProductRules = {
  generatorId: 'nxt-lift-intermediario',
  product: 'weight-training',
  kind: 'base',
  origin: 'script',
  sources: [],
  tiers: [{ tier: 'S' }, { tier: 'A' }, { tier: 'B' }],
  exercises: [
    { id: 'leg-press-45', name: 'Leg Press 45°', tier: 'S', group: 'quadriceps' },
    { id: 'rotacao-no-cabo', name: 'Rotação no Cabo', tier: 'B', group: 'core' },
  ],
  splits: [],
  phases: [{ id: 'base', name: 'Base', deload: false }],
  periodization: [1, 2, 3, 4, 5].map((week) => ({ week, phaseId: 'base', byTier: { S: { sets: '3', reps: '6-8', rir: '2' }, A: { sets: '3', reps: '8-10', rir: '2' }, B: { sets: '5', reps: '10-12', rir: '3' } } })),
  constraints: { weeks: { kind: 'fixed', n: 5 } },
  unparsed: [],
}
const catalog = [
  { name: 'Leg Press 45°', group: 'QUAD', video: 'https://v/lp' },
  { name: 'Leg Press Unilateral', group: 'QUAD', video: null },
  { name: 'Remada Baixa', group: 'COSTAS', video: 'https://v/rb' },
]

// Cenários: "Nome fora da lista não é aceito", "Valor fora das restrições é recusado"
test('recusas com o motivo: nome fora do catálogo, já está, semana 6 do intermediário, tier inexistente', () => {
  const v = validateChanges(inter, catalog, [
    { kind: 'add', exercise: 'Leg Press Uni', tier: 'A', video: null }, // parecido, mas não é o nome
    { kind: 'add', exercise: 'Leg Press 45°', tier: 'A', video: null },
    { kind: 'period', week: 6, field: 'sets', tier: 'B', from: '', to: '4' },
    { kind: 'tier', exercise: 'Rotação no Cabo', from: 'B', to: 'Z' },
    { kind: 'add', exercise: 'Remada Baixa', tier: 'X', video: null },
    { kind: 'remove', exercise: 'Supino Inexistente' },
  ])
  assert.deepEqual(
    v.rejected.map((r) => [r.index, r.reason]),
    [
      [0, '“Leg Press Uni”: o nome não está na lista do catálogo do app'],
      [1, '“Leg Press 45°” já está na lista curada'],
      [2, 'o ciclo do intermediário tem 5 semanas'],
      [3, 'o tier Z não existe no intermediário (tiers: S, A, B)'],
      [4, 'o tier X não existe no intermediário (tiers: S, A, B)'],
      [5, '“Supino Inexistente” não está na lista curada do intermediário'],
    ],
  )
  assert.equal(v.changes.length, 0)
  // nenhum sinônimo sugerido como se fosse o mesmo exercício
  assert.ok(!v.rejected[0].reason.includes('Leg Press Unilateral'))
})

// Cenários: "Adicionar exercício pelo catálogo", "Exercício sem vídeo é avisado", "Remover, mudar tier e editar a periodização"
test('aceitas: vídeo e grupo vêm do catálogo, from vem da main, aviso "sem vídeo no card"', () => {
  const v = validateChanges(inter, catalog, [
    { kind: 'add', exercise: ' Leg  Press Unilateral ', tier: 'A', video: 'https://falso' },
    { kind: 'tier', exercise: 'Rotação no Cabo', from: 'S', to: 'A' },
    { kind: 'remove', exercise: 'Leg Press 45°' },
    { kind: 'period', week: 4, field: 'sets', tier: 'B', from: '?', to: '4' },
  ])
  assert.deepEqual(v.rejected, [])
  assert.deepEqual(v.changes, [
    { kind: 'add', exercise: 'Leg Press Unilateral', tier: 'A', group: 'QUAD', video: null },
    { kind: 'tier', exercise: 'Rotação no Cabo', from: 'B', to: 'A' },
    { kind: 'remove', exercise: 'Leg Press 45°' },
    { kind: 'period', week: 4, field: 'sets', tier: 'B', from: '5', to: '4' },
  ])
  assert.deepEqual(v.warnings, ['“Leg Press Unilateral”: sem vídeo no card'])
})

// Cenário: "Ver o que será tocado antes de abrir"
test('prévia: resumo antes → depois, cópias com repo e arquivo, live false', () => {
  const p = previewChangeSet(inter, catalog, [{ kind: 'tier', exercise: 'Rotação no Cabo', from: 'B', to: 'A' }, { kind: 'period', week: 9, field: 'rir', tier: 'S', from: '', to: '1' }], false)
  assert.equal(p.live, false)
  assert.deepEqual(p.summary, ['“Rotação no Cabo”: tier B → A', 'Semana 9, RIR do tier S: — → 1'])
  assert.deepEqual(p.rejected, [{ index: 1, reason: 'o ciclo do intermediário tem 5 semanas' }])
  const paths = p.files.map((f) => `${f.repo}:${f.path}`)
  assert.ok(paths.includes('agents:skills/nxt-lift-intermediario/references/tier-list.md'))
  assert.ok(paths.includes('mastra:packages/nxt-lift-intermediate-script/src/data/tier-list.ts'))
  assert.ok(paths.includes('mastra:packages/nxt-lift-intermediate-lesao-script/src/data/tier-list.ts'), 'a cópia na versão com lesão')
  assert.ok(paths.includes('vault-nxt:10-projects/nxt-training-agents/specs/validator-prompt.md'))
  assert.ok(!paths.some((x) => x.endsWith('rules.json')), 'sem fonte única: não inventa o rules.json')
  assert.ok(!paths.some((x) => x.includes('exercise-catalog') || x.includes('n8n')), 'mudar tier não mexe em vídeo nem n8n')
  assert.match(p.files.find((f) => f.repo === 'vault-nxt')!.what, /atualizar no vault depois do merge/)
})

test('checklist: fonte única primeiro quando existe; validador fica para depois do merge', () => {
  const items = copyChecklist('nxt-lift-iniciante-lesao', { mode: 'mudar', changes: [{ kind: 'add', exercise: 'x', tier: 'A', video: null }], hasSource: true })
  assert.equal(items[0].copy, 'fonte-unica')
  assert.equal(items[0].path, 'skills/nxt-lift-iniciante-lesao/rules.json')
  const copies = new Set(items.map((i) => i.copy))
  for (const c of ['fonte-unica', 'skill', 'script', 'lesao', 'video', 'validador', 'n8n']) assert.ok(copies.has(c as never), c)
  assert.ok(items.filter((i) => i.copy === 'validador').every((i) => i.afterMerge))
  assert.ok(items.filter((i) => i.copy !== 'validador').every((i) => !i.afterMerge))
})

const view = (over: Partial<GeneratorRules>): GeneratorRules =>
  ({
    id: 'nxt-lift-intermediario',
    label: 'Musculação — intermediário',
    kind: 'base',
    origin: 'script',
    notice: '',
    copies: ['skill', 'script'],
    divergent: 0,
    counts: {},
    tiers: [{ tier: 'S', rest: '120s', seals: { skill: { state: 'diff', text: 'rest 90s', ref: 'agents:p.md' } } }],
    exercises: [{ id: 'a', name: 'Afundo BW', tier: 'B', video: null, seals: {} }],
    splits: [],
    phases: [],
    periodization: [{ week: 1, phaseId: 'b', byTier: { B: { sets: '3' } }, deload: false, seals: {}, cellDiffs: [] }],
    constraints: { seals: {} },
    outsideCurated: [],
    ...over,
  }) as GeneratorRules

test('consolidar lista cada divergência; alinhar acha a regra pelo texto da tela', () => {
  const v = view({})
  assert.deepEqual(divergencesOf(v), ['Tiers · tier S — referência: descanso 120s | skill: diferente (rest 90s) — agents:p.md'])
  assert.equal(findRule(v, 'tier S')?.value, 'descanso 120s')
  assert.equal(findRule(v, 'tier Z'), null)
})

// Cenário: "Checklist das cópias no trabalho" (aba Regras: no ar × trabalho)
test('diferença main × worktree regra a regra', () => {
  const main = view({})
  const work = view({
    exercises: [{ id: 'a', name: 'Afundo BW', tier: 'A', video: null, seals: {} }, { id: 'r', name: 'Remada Baixa', tier: 'A', video: 'v', seals: {} }],
    periodization: [{ week: 1, phaseId: 'b', byTier: { B: { sets: '4' } }, deload: false, seals: {}, cellDiffs: [] }],
  })
  assert.deepEqual(diffRules(main, work), [
    { section: 'Exercícios', rule: 'Afundo BW', main: 'tier B', work: 'tier A' },
    { section: 'Periodização', rule: 'S1 · séries do tier B', main: '3', work: '4' },
    { section: 'Exercícios', rule: 'Remada Baixa', main: '—', work: 'tier A' },
  ])
  assert.deepEqual(diffRules(main, main), [])
})
