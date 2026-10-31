// Regras dos geradores contra fixtures pequenas (`__fixtures__/`): parser de markdown
// da skill (inclusive tabela quebrada → `unparsed`), extração do script pelo worker e
// normalização de Força p/ Corredores e Corrida a partir dos exports.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { ModulesExtract } from '../extract.js'
import { copiesOf } from './copies.js'
import { numericUnion, rulesFromScript, runningFromModules, strengthRunnersFromModules } from './from-script.js'
import { injuryMark, readSkillFiles, rulesFromSkill, skillRules, splitCellNames } from './from-skill.js'
import { GENERATORS, generator, pairOf } from './generators.js'
import { cleanName, parseMarkdown, slug } from './markdown.js'
import { ProductRulesSchema, RuleCopySchema } from './schema.js'
import type { ProductRules } from './types.js'

const FX = fileURLToPath(new URL('./__fixtures__/', import.meta.url))
const roots = { app: `${FX}app`, mastra: `${FX}mastra`, agents: `${FX}agents` }

const valid = (r: ProductRules) => {
  const v = ProductRulesSchema.safeParse(r)
  assert.ok(v.success, v.success ? '' : JSON.stringify(v.error.issues, null, 2))
}
const ex = (r: ProductRules, name: string) => r.exercises.find((e) => e.name === name)

test('GENERATORS: 8 geradores, ids únicos, só Força p/ Corredores sem skill', () => {
  assert.equal(GENERATORS.length, 8)
  assert.equal(new Set(GENERATORS.map((g) => g.id)).size, 8)
  assert.deepEqual(GENERATORS.filter((g) => !g.skill).map((g) => g.id), ['nxt-strength-runners'])
  assert.equal(generator('nxt-lift-iniciante').script, 'nxt-lift-beginer-script')
  assert.equal(pairOf('nxt-lift-avancado')?.id, 'nxt-lift-avancado-lesao')
  assert.equal(pairOf('nxt-run'), null)
  assert.throws(() => generator('nao-existe'), /gerador desconhecido/)
})

test('markdown: nome só com trim, espaço duplo e NFC; slug sem acento', () => {
  assert.equal(cleanName('  Supino  Vertical  Máquina '), 'Supino Vertical Máquina')
  assert.equal(slug('Leg Press 45°'), 'leg-press-45')
  const d = parseMarkdown('## A\n\n| X | Y |\n|---|---|\n| 1 | 2 \\| 3 |\n| só um |\n\n- bullet\n')
  assert.equal(d.tables.length, 1)
  assert.deepEqual(d.tables[0].rows[0].cells, ['1', '2 | 3'])
  assert.equal(d.tables[0].rows[1].broken, true)
  assert.deepEqual(d.bullets.map((b) => b.text), ['bullet'])
  assert.deepEqual(splitCellNames('Bi-Set Antagonista: Cadeira Extensora (1.5 Reps) + Mesa Flexora'), ['Cadeira Extensora (1.5 Reps)', 'Mesa Flexora'])
  assert.deepEqual(injuryMark('🚫 → Crucifixo Crossover'), { status: 'bloqueado', substitute: 'Crucifixo Crossover' })
  assert.deepEqual(injuryMark('⚠', 'Amp. reduzida'), { status: 'adaptar', note: 'Amp. reduzida' })
  assert.equal(injuryMark('talvez'), null)
})

test('skill: tier-list, periodização, splits, parâmetros e lesão a partir do markdown', async () => {
  const r = (await rulesFromSkill(roots, 'nxt-lift-iniciante-lesao'))!
  valid(r)
  assert.equal(r.origin, 'skill')
  assert.equal(r.kind, 'lesao')

  // colunas achadas pelo cabeçalho: coluna extra ignorada, ordem diferente aceita, coluna ausente = campo ausente
  assert.deepEqual(r.exercises.map((e) => e.name), ['Supino Vertical Máquina', 'Leg Press 45°', 'Afundo BW'])
  assert.deepEqual(ex(r, 'Supino Vertical Máquina'), {
    id: 'supino-vertical-maquina',
    name: 'Supino Vertical Máquina',
    tier: 'A',
    type: 'FIXO',
    group: 'PEITORAL',
    factor: 10,
    complexity: 'Básica',
    equipment: 'Máquina',
    pattern: 'Empurrar',
    obs: 'nota',
    injury: { joelho: { status: 'livre' }, quadril: { status: 'livre' } },
  })
  assert.equal(ex(r, 'Leg Press 45°')?.equipment, undefined)

  // periodização: fases do produto, deload só onde nomeado
  assert.deepEqual(r.phases.map((p) => [p.name, p.deload]), [['Adaptação', false], ['Pico', false], ['Deload Ativo', true]])
  assert.deepEqual(r.periodization[0], { week: 1, phaseId: 'adaptacao', volume: 'MEV', byTier: { S: { reps: '8', rir: '3–4' }, A: { reps: '10', rir: '3–4' }, B: { reps: '12', rir: '3–4' } } })
  assert.equal(r.periodization[2].byTier.S.reps, '6–7')
  assert.deepEqual(r.constraints, { weeks: { kind: 'fixed', n: 3 }, daysPerWeek: [2], durations: [30, 60] })

  assert.deepEqual(r.tiers, [
    { tier: 'S', label: 'S STRAIGHT', reps: '8 → 10', rest: '120–150s', cadence: '3-0-1-0' },
    { tier: 'ISO', label: 'ISO (Core)', reps: '20–30s', rest: '60s', cadence: 'Isométrico' },
  ])

  // splits: arquétipo no título ou no texto; bi-set vira dois nomes; nomes como escritos (fora da lista inclusive)
  assert.equal(r.splits.length, 2)
  assert.deepEqual(r.splits[0], {
    id: '2x-v1',
    freq: 2,
    name: 'Full Body A/B',
    archetype: 'classica',
    days: [
      { label: 'DIA A — Terça', exercises: ['Leg Press 45°', 'Elevação Lateral com Halteres'] },
      { label: 'DIA B — Sexta', exercises: ['Supino Vertical Máquina', 'Afundo BW'] },
    ],
  })
  assert.equal(r.splits[1].archetype, 'texto-livre')
  assert.deepEqual(r.splits[1].days, [])

  // lesão: status por região (legenda J/Q → joelho/quadril)
  assert.deepEqual(ex(r, 'Leg Press 45°')?.injury, { joelho: { status: 'adaptar', note: 'amplitude ≤90°' }, quadril: { status: 'livre' } })
  assert.deepEqual(ex(r, 'Afundo BW')?.injury?.joelho, { status: 'bloqueado', substitute: 'Leg Press 45°' })
  assert.deepEqual(r.injuryRules, [
    { region: 'joelho', category: 'Amplitude', text: 'Leg Press: máximo 90°.' },
    { region: 'quadril', category: 'Evitar', text: 'Afundo profundo.' },
    { region: 'joelho', category: 'Tabela de reabilitadores', text: 'Obrigatório: Glute Bridge BW' },
  ])

  // o único `unparsed` é a variação só em prosa
  assert.equal(r.unparsed.length, 1, JSON.stringify(r.unparsed))
  assert.match(r.unparsed[0].text, /Variação 2 — Só texto" descrita só em texto livre/)
  assert.ok(r.sources.includes('agents:skills/nxt-lift-iniciante-lesao/references/tier-list.md'))
})

test('skill: tabela markdown quebrada vai para unparsed, nada é inventado', async () => {
  const broken = await readFile(`${FX}broken-table.md`, 'utf8')
  const r = skillRules(generator('nxt-lift-iniciante'), { 'references/tier-list.md': broken })
  valid(r)
  // a linha boa entra; a do fator ilegível entra sem fator; as quebradas não entram
  assert.deepEqual(r.exercises.map((e) => [e.name, e.factor]), [
    ['Puxada Alta Pronada', 15],
    ['Remada Curvada DB', undefined],
  ])
  const texts = r.unparsed.filter((u) => u.file.endsWith('tier-list.md')).map((u) => [u.line, u.text])
  assert.deepEqual(texts, [
    [8, 'linha com 3 células, cabeçalho tem 4: | Remada Baixa | A | FIXO |'],
    [9, 'linha sem exercício ou tier: | | B | LIVRE | F20 |'],
    [10, 'fator "F-vinte" não é número: | Remada Curvada DB | A | LIVRE | F-vinte |'],
  ])
  // o que falta (periodização, splits) fica ausente e registrado — sem semanas inventadas
  assert.equal(r.constraints.weeks, undefined)
  assert.deepEqual(r.periodization, [])
  assert.ok(r.unparsed.some((u) => u.file.endsWith('periodizacao.md') && /periodização não extraída/.test(u.text)))
})

test('skill: gerador sem skill devolve null', async () => {
  assert.equal(await rulesFromSkill(roots, 'nxt-strength-runners'), null)
})

test('script: importa os módulos de dados pelo worker e normaliza (musculação com lesão)', async () => {
  const r = await rulesFromScript(roots, 'nxt-lift-iniciante-lesao')
  valid(r)
  assert.equal(r.origin, 'script')
  assert.deepEqual(r.exercises.map((e) => e.name), ['Leg Press 45°', 'Supino Vertical Máquina', 'Afundo BW'])
  assert.deepEqual(ex(r, 'Leg Press 45°'), { id: 'leg-press-45', name: 'Leg Press 45°', tier: 'S', type: 'FIXO', group: 'quadriceps', factor: 30, complexity: 'Básica' })
  assert.deepEqual(ex(r, 'Afundo BW')?.injury, { joelho: { status: 'bloqueado' }, quadril: { status: 'bloqueado' } })

  assert.deepEqual(r.phases.map((p) => [p.id, p.deload]), [['adaptacao', false], ['pico', false], ['deload-ativo', true]])
  assert.deepEqual(r.periodization[0], { week: 1, phaseId: 'adaptacao', byTier: { S: { sets: '3', reps: '8', rir: '3' }, A: { sets: '3', reps: '10', rir: '3' }, B: { sets: '3', reps: '12', rir: '3' } } })
  assert.deepEqual(r.constraints, { weeks: { kind: 'fixed', n: 3 }, daysPerWeek: [2, 3], durations: [30, 60] })
  assert.deepEqual(r.tiers, [{ tier: 'S', rest: '150s' }, { tier: 'A', rest: '105s' }, { tier: 'B', rest: '75s' }])

  assert.deepEqual(r.splits.map((s) => [s.id, s.name, s.days.map((d) => d.label)]), [
    ['2x', 'Full Body A/B', ['FULLBODY_A', 'FULLBODY_B']],
    ['3x', 'Full Body A/B/C', ['FULL A', 'FULLBODY_B', 'FULLBODY_A']],
  ])
  assert.deepEqual(r.splits[0].days[0].slots, [{ group: 'quadriceps', tier: 'S' }, { group: 'peitoral', tier: 'A' }])
  assert.equal(r.splits[0].archetype, undefined)

  const u = r.unparsed.map((x) => x.text)
  assert.ok(u.some((t) => /BLOCKED\.quadril: "Exercício Que Não Existe" não está no CATALOG/.test(t)), u.join('\n'))
  assert.ok(u.some((t) => /^WARN não é exportado/.test(t)))
  assert.ok(u.some((t) => /^ADAPT_TEXT não é exportado/.test(t)))
  assert.ok(r.sources.includes('mastra:packages/nxt-lift-beginer-lesao-script/src/data/tier-list.ts#CATALOG'))
})

test('script: módulo ausente vira unparsed, campos ficam ausentes', async () => {
  const r = await rulesFromScript(roots, 'nxt-lift-iniciante')
  valid(r)
  assert.deepEqual(r.exercises, [])
  assert.equal(r.constraints.weeks, undefined)
  assert.ok(r.unparsed.some((u) => /CATALOG ausente/.test(u.text)))
  assert.ok(r.unparsed.some((u) => /PHASE_NAME ausente/.test(u.text)))
})

const SR = 'packages/nxt-strength-runners-script/src'
const srModules = (): ModulesExtract => ({
  exports: {
    [`${SR}/data/phases.ts`]: {
      PHASES: ['BASE', 'INTENSIFICACAO', 'POLIMENTO'],
      PHASE_PARAMS: { BASE: { rest_sec: 75 } },
      MIN_CYCLE_WEEKS: 4,
      MAX_CYCLE_WEEKS: 12,
      PHASE_DISTRIBUTION_BY_CYCLE: { 4: { BASE: 2, INTENSIFICACAO: 1, POLIMENTO: 1 } },
      WEEK_UNDULATION: [
        { phase: 'BASE', week_in_phase: 1, volume: 'medio' },
        { phase: 'BASE', week_in_phase: 2, volume: 'alto' },
      ],
    },
    [`${SR}/data/pool.ts`]: { POOL: [{ id: 'x', name_en: 'Hip Thrust', name_pt: null, tier: 'A', category: 'forca', slot: 'mmii__gluteo', equip: 'alta' }] },
    [`${SR}/data/rules.ts`]: { TIER_ROLES: { S: { role: 'T1 (âncora)', description: 'compostos' } } },
    [`${SR}/macro.ts`]: { DEFAULT_CYCLE_WEEKS: 4 },
  },
  calls: [
    { file: `${SR}/macro.ts`, fn: 'cyclePlan', args: [{}], result: { weeks: 4, phase_by_week: ['BASE', 'BASE', 'INTENSIFICACAO', 'POLIMENTO'] } },
    { file: `${SR}/macro.ts`, fn: 'weeksUntilRace', args: [{}], result: 8 },
  ],
  errors: [],
})

test('script: Força p/ Corredores — restrições do script, fases sem deload', () => {
  const types = 'export type SessionsPerWeek = 2 | 3;\nexport type SessionDuration = 30 | 45 | 60 | 90;\n'
  const r = strengthRunnersFromModules(generator('nxt-strength-runners'), srModules(), types)
  valid(r)
  assert.deepEqual(r.constraints, { weeks: { kind: 'range', min: 4, max: 12, default: 4, byRaceDate: true }, daysPerWeek: [2, 3], durations: [30, 45, 60, 90] })
  assert.ok(r.phases.every((p) => !p.deload))
  assert.deepEqual(r.phases[0], { id: 'base', name: 'BASE', deload: false, params: { rest_sec: 75 } })
  assert.deepEqual(r.periodization.map((w) => [w.week, w.phaseId, w.volume]), [
    [1, 'base', 'medio'],
    [2, 'base', 'alto'],
    [3, 'intensificacao', undefined],
    [4, 'polimento', undefined],
  ])
  assert.deepEqual(r.phaseDistribution, { 4: { base: 2, intensificacao: 1, polimento: 1 } })
  assert.deepEqual(r.exercises, [{ id: 'hip-thrust', name: 'Hip Thrust', tier: 'A', type: 'forca', group: 'mmii__gluteo', equipment: 'alta' }])
  assert.deepEqual(r.tiers, [{ tier: 'S', label: 'T1 (âncora)', role: 'compostos' }])
  assert.deepEqual(r.unparsed, [])
  assert.ok(r.sources.includes(`mastra:${SR}/types.ts#SessionsPerWeek`))
})

test('script: Força p/ Corredores sem os tipos não preenche dias nem durações', () => {
  const r = strengthRunnersFromModules(generator('nxt-strength-runners'), srModules(), 'export type SessionsPerWeek = number;')
  valid(r)
  assert.equal(r.constraints.daysPerWeek, undefined)
  assert.equal(r.constraints.durations, undefined)
  assert.equal(r.unparsed.length, 2)
  assert.deepEqual(numericUnion('export type X = 2 | 3;', 'X'), [2, 3])
  assert.equal(numericUnion('export type X = 2 | "3";', 'X'), null)
})

test('script: Corrida — semanas pela data da prova, métodos e templates', () => {
  const RUN = 'packages/nxt-run-script/src'
  const m: ModulesExtract = {
    exports: {
      [`${RUN}/data/periodization.ts`]: { PHASE_DB: { base: 'base', taper: 'polish', deload: 'adaptation' } },
      [`${RUN}/data/methods.ts`]: { METHODS: { 'Easy Run': { name: 'Easy Run', zone: 'base', quality: false } } },
      [`${RUN}/data/templates.ts`]: { TEMPLATES: { VO2max: { '5k10k': { p1: 'VO2max Intervals', p2: 'Easy Run', p3: 'Strides', grids: { 3: ['Easy Run', '—'] }, kmRange: { 3: '20–25' } } } } },
    },
    calls: [{ file: `${RUN}/data/periodization.ts`, fn: 'weekPlan', args: ['prova', 1, 10], result: { fase: 'prova' } }],
    errors: [],
  }
  const r = runningFromModules(generator('nxt-run'), m)
  valid(r)
  assert.deepEqual(r.constraints, { weeks: { kind: 'race' } })
  assert.deepEqual(r.phases.map((p) => [p.id, p.deload]), [['base', false], ['taper', false], ['deload', true]])
  assert.deepEqual(r.running?.methods, [{ name: 'Easy Run', zone: 'base', quality: false }])
  assert.deepEqual(r.running?.templates, [{ limitante: 'VO2max', objetivo: '5k10k', p1: 'VO2max Intervals', p2: 'Easy Run', p3: 'Strides', grids: { 3: ['Easy Run', '—'] }, kmRange: { 3: '20–25' } }])
  // sem weekPlan, as semanas não são presumidas
  const r2 = runningFromModules(generator('nxt-run'), { ...m, calls: [] })
  assert.equal(r2.constraints.weeks, undefined)
  assert.ok(r2.unparsed.some((u) => /weekPlan/.test(u.text)))
})

test('copiesOf: mapa de cópias por gerador', () => {
  for (const g of GENERATORS) for (const c of copiesOf(g.id)) assert.ok(RuleCopySchema.safeParse(c).success, `${g.id}: ${JSON.stringify(c)}`)
  const kinds = (id: string) => [...new Set(copiesOf(id).map((c) => c.copy))]
  assert.deepEqual(kinds('nxt-lift-iniciante'), ['fonte-unica', 'skill', 'script', 'lesao', 'video', 'validador', 'n8n'])
  assert.deepEqual(kinds('nxt-run'), ['fonte-unica', 'skill', 'script'])
  assert.deepEqual(kinds('nxt-strength-runners'), ['fonte-unica', 'script'])
  assert.equal(copiesOf('nxt-strength-runners')[0].path, 'skills/nxt-strength-runners/rules.json')
  assert.equal(copiesOf('nxt-lift-avancado')[0].path, 'skills/nxt-lift-avancado/rules.json')
  // base: a cópia duplicada no -lesao; -lesao: lesao.ts e as tabelas por região
  assert.ok(copiesOf('nxt-lift-iniciante').some((c) => c.copy === 'lesao' && c.path === 'packages/nxt-lift-beginer-lesao-script/src/data/tier-list.ts'))
  const les = copiesOf('nxt-lift-intermediario-lesao').filter((c) => c.copy === 'lesao').map((c) => c.path)
  assert.ok(les.includes('packages/nxt-lift-intermediate-lesao-script/src/data/lesao.ts'))
  assert.ok(les.includes('skills/nxt-lift-intermediario-lesao/references/tier-list-substituicoes.md'))
  assert.deepEqual(
    copiesOf('nxt-lift-avancado-lesao').filter((c) => c.copy === 'validador').map((c) => c.symbol),
    ['Apêndice B.4', 'Apêndice D.3', 'Apêndice B.5'],
  )
})
