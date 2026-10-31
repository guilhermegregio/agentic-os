// Fonte única × script (resolveRules) e selos por regra (compareRules) com fixtures
// pequenas montadas aqui — sem worker, exceto no caso que lê o script da fixture.
import assert from 'node:assert/strict'
import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { compareRules } from './parity.js'
import { NO_SOURCE_NOTICE, originNotice, parseSource, readN8nCurated, readValidatorList, readVideoCatalog, resolveRules, rulesReader, sourcePath, type ResolvedRules } from './resolve.js'
import type { ProductRules, RuleExercise } from './types.js'

const FX = fileURLToPath(new URL('./__fixtures__/', import.meta.url))
const cleanups: (() => Promise<unknown>)[] = []
after(() => Promise.all(cleanups.map((f) => f())))
const tmp = async (p: string) => {
  const d = await mkdtemp(join(tmpdir(), `nxt-rules-${p}-`))
  cleanups.push(() => rm(d, { recursive: true, force: true }))
  return d
}

const ex = (name: string, tier: string, type = 'FIXO'): RuleExercise => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, tier, type })
const cell = (sets: string, reps: string, rir: string) => ({ sets, reps, rir })

/** Avançado de brinquedo: 4 semanas (S4 = deload), 3 exercícios, split 2x. */
function lift(over: Partial<ProductRules> = {}): ProductRules {
  return {
    generatorId: 'nxt-lift-avancado',
    product: 'weight-training',
    kind: 'base',
    origin: 'script',
    sources: [],
    tiers: [{ tier: 'S', rest: '150s' }, { tier: 'A', rest: '90s' }, { tier: 'B', rest: '75s' }],
    exercises: [ex('Supino Reto com Barra', 'S', 'LIVRE'), ex('Supino Vertical Máquina', 'A'), ex('Peck Deck', 'B')],
    splits: [{ id: '2x', freq: 2, name: 'Full Body', days: [{ label: 'A', exercises: [] }] }],
    phases: [
      { id: 'acumulacao', name: 'Acumulação', deload: false },
      { id: 'pico', name: 'Pico', deload: false },
      { id: 'deload', name: 'Deload', deload: true },
    ],
    periodization: [1, 2, 3, 4].map((w) => ({
      week: w,
      phaseId: w === 4 ? 'deload' : w === 3 ? 'pico' : 'acumulacao',
      byTier: { S: cell('3', '8', '3'), A: cell('3', '10', '2–3'), B: cell(w === 4 ? '5' : '3', '12', '2') },
    })),
    constraints: { weeks: { kind: 'fixed', n: 4 }, daysPerWeek: [2], durations: [60] },
    unparsed: [],
    ...over,
  }
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const ref = (rules: ProductRules, origin: ResolvedRules['origin'] = 'script'): ResolvedRules => ({ rules, origin })

// ---------------------------------------------------------------------------
// resolveRules
// ---------------------------------------------------------------------------

test('resolveRules: sem rules.json a referência é o script, com o aviso do contrato', async () => {
  const agents = await tmp('agents')
  const script = lift()
  const r = await resolveRules({ app: agents, mastra: agents, agents }, 'nxt-lift-avancado', async () => script)
  assert.equal(r.origin, 'script')
  assert.equal(r.rules, script)
  assert.equal(r.sourceErrors, undefined)
  assert.equal(originNotice(r, 'nxt-lift-avancado'), NO_SOURCE_NOTICE)
  assert.equal(NO_SOURCE_NOTICE, 'ainda sem fonte única: mostrando o script, que é o que gera o treino')
})

test('resolveRules: rules.json válido é a fonte única (o script nem é lido)', async () => {
  const agents = await tmp('agents')
  await mkdir(join(agents, 'skills/nxt-lift-avancado'), { recursive: true })
  await writeFile(join(agents, sourcePath('nxt-lift-avancado')), JSON.stringify(lift({ origin: 'script' })))
  const r = await resolveRules({ app: agents, mastra: agents, agents }, 'nxt-lift-avancado', async () => assert.fail('não devia ler o script'))
  assert.equal(r.origin, 'fonte-unica')
  assert.equal(r.rules.origin, 'fonte-unica')
  assert.match(originNotice(r, 'nxt-lift-avancado'), /fonte única do gerador \(nxt-training-agents\/skills\/nxt-lift-avancado\/rules\.json\)/)
})

test('resolveRules: rules.json inválido mostra o script e devolve os erros do zod', async () => {
  const agents = await tmp('agents')
  await mkdir(join(agents, 'skills/nxt-lift-avancado'), { recursive: true })
  const bad = lift()
  bad.periodization[0].phaseId = 'fase-que-nao-existe'
  ;(bad as unknown as Record<string, unknown>).tiers = 'S, A, B'
  await writeFile(join(agents, sourcePath('nxt-lift-avancado')), JSON.stringify(bad))
  const script = lift()
  const r = await resolveRules({ app: agents, mastra: agents, agents }, 'nxt-lift-avancado', async () => script)
  assert.equal(r.origin, 'script')
  assert.equal(r.rules, script)
  assert.ok(r.sourceErrors!.some((e) => e.startsWith('tiers:')), r.sourceErrors!.join('\n'))

  assert.match((parseSource('{ nope', 'nxt-lift-avancado') as { errors: string[] }).errors[0], /não é JSON válido/)
  assert.match((parseSource(JSON.stringify(lift()), 'nxt-lift-iniciante') as { errors: string[] }).errors[0], /generatorId/)

  // o inválido também conta como divergência no rules-parity
  const p = compareRules(r, { script })
  assert.deepEqual(p.sourceErrors, r.sourceErrors)
})

test('resolveRules: lê o script da fixture pelo worker quando não há fonte única', async () => {
  const r = await resolveRules({ app: `${FX}app`, mastra: `${FX}mastra`, agents: `${FX}agents` }, 'nxt-lift-iniciante-lesao')
  assert.equal(r.origin, 'script')
  assert.equal(r.rules.periodization.length, 3)
})

// ---------------------------------------------------------------------------
// compareRules
// ---------------------------------------------------------------------------

test('periodização: célula divergente vira "script: 4" e a linha mostra os selos das cópias', () => {
  const source = lift({ origin: 'fonte-unica' })
  const script = clone(source)
  script.origin = 'script'
  script.periodization[3].byTier.B.sets = '4'
  const skill = clone(source)
  skill.origin = 'skill'
  // a skill só declara RIR: séries e reps não ganham selo dela; "2-3" = "2–3"
  skill.periodization.forEach((w) => Object.values(w.byTier).forEach((c) => (delete c.sets, delete c.reps, c.rir === '2–3' && (c.rir = '2-3'))))
  const p = compareRules(ref(source, 'fonte-unica'), { script, skill, lesao: [clone(script)] })

  const s4 = p.periodization.find((w) => w.week === 4)!
  assert.equal(s4.deload, true)
  assert.deepEqual(s4.cellDiffs.filter((d) => d.text.startsWith('script')), [{ cell: 'B.sets', text: 'script: 4' }])
  assert.equal(s4.seals.script!.state, 'diff')
  assert.match(s4.seals.script!.ref!, /^mastra:packages\/nxt-lift-advanced-script\/src\/data\/periodization\.ts#PHASE_NAME$/)
  assert.equal(s4.seals.skill!.state, 'ok')
  assert.equal(s4.seals.lesao!.state, 'diff')
  assert.match(s4.seals.lesao!.text!, /lesão \(script\)/)
  // só as cópias que se aplicam à periodização: vídeo e n8n não aparecem
  assert.deepEqual(Object.keys(s4.seals).sort(), ['lesao', 'script', 'skill'])
  assert.equal(p.periodization.find((w) => w.week === 1)!.seals.script!.state, 'ok')
})

test('exercício no script e fora da skill: skill —, script ✓, e conta como divergente', () => {
  const script = lift()
  const skill = clone(script)
  skill.origin = 'skill'
  skill.exercises = skill.exercises.filter((e) => e.name !== 'Peck Deck')
  skill.exercises.push(ex('Crucifixo Inclinado no Cabo', 'A'))
  const p = compareRules(ref(script), { script, skill })
  const peck = p.exercises.find((e) => e.name === 'Peck Deck')!
  assert.equal(peck.seals.skill!.state, 'missing')
  assert.equal(peck.seals.script!.state, 'ok')
  // na skill e não no script: linha extra, fora da lista curada
  const extra = p.exercises.find((e) => e.name === 'Crucifixo Inclinado no Cabo')!
  assert.deepEqual(extra.extraIn, ['skill'])
  assert.equal(extra.seals.skill!.state, 'diff')
  assert.equal(extra.seals.script!.state, 'missing')
  assert.equal(p.divergent, 2)
  assert.deepEqual(p.counts.skill, { ok: 2 + 3 + 1 + 4 + 1, diff: 1, missing: 1 })

  // tier diferente na skill
  skill.exercises[0].tier = 'A'
  assert.equal(compareRules(ref(script), { script, skill }).exercises[0].seals.skill!.text, 'tier A')
})

test('split com nome fora da lista curada é divergência; só trim, espaço duplo e NFC contam como igual', () => {
  const script = lift()
  const skill = clone(script)
  skill.origin = 'skill'
  skill.splits = [
    {
      id: '2x-v1',
      freq: 2,
      name: 'Full Body',
      days: [{ label: 'A', exercises: ['Supino  Vertical Máquina ', 'Supino Vertical Máquina', 'supino vertical máquina', 'Supino Vertical Maquina', 'Crucifixo Máquina'] }],
    },
  ]
  const p = compareRules(ref(script), { script, skill })
  assert.deepEqual(p.splits[0].outsideCurated, ['supino vertical máquina', 'Supino Vertical Maquina', 'Crucifixo Máquina'])
  assert.equal(p.splits[0].seals.skill!.state, 'diff')
  assert.match(p.splits[0].seals.skill!.text!, /^fora da lista curada: /)
  assert.equal(p.splits[0].seals.script!.state, 'ok')
  assert.ok(p.outsideCurated.every((x) => x.where === 'skill:split 2x-v1'))
  assert.ok(p.divergent >= 1)
})

test('cópias de exercício: vídeo, validador e n8n por nome exato (sem alias)', () => {
  const script = lift()
  const p = compareRules(ref(script), {
    script,
    video: [
      { name: 'Supino Reto com Barra', slug: 'supino-reto-com-barra', video: 'https://v/1', nameEn: 'Barbell Bench Press' },
      { name: 'Supino Vertical Máquina', slug: 'x', video: null, nameEn: 'chest press' },
    ],
    validador: [{ name: 'Supino Reto com Barra', tier: 'S', type: 'LIVRE' }, { name: 'Supino Vertical Máquina', tier: 'B' }, { name: 'Pec Deck', tier: 'B' }],
    n8n: ['barbell bench press'],
  })
  const [supino, vertical, peck] = p.exercises
  assert.equal(supino.video, 'https://v/1')
  assert.deepEqual([supino.seals.video!.state, supino.seals.validador!.state, supino.seals.n8n!.state], ['ok', 'ok', 'ok'])
  assert.deepEqual([vertical.seals.validador!.state, vertical.seals.validador!.text], ['diff', 'tier B'])
  assert.equal(vertical.seals.n8n!.state, 'missing')
  assert.equal(peck.video, null)
  assert.deepEqual([peck.seals.video!.state, peck.seals.validador!.state], ['missing', 'missing'])
  assert.deepEqual(p.outsideCurated, [{ name: 'Pec Deck', where: 'validador:tier-list' }])
  assert.deepEqual(p.copies, ['script', 'video', 'validador', 'n8n'])
})

test('Força p/ Corredores: dias [2, 3] e só o que a regra declara (nada inventado)', () => {
  const sr: ProductRules = {
    ...lift(),
    generatorId: 'nxt-strength-runners',
    product: 'strength-runners',
    splits: [],
    phases: [{ id: 'base', name: 'BASE', deload: false }],
    periodization: [{ week: 1, phaseId: 'base', byTier: {} }],
    constraints: { weeks: { kind: 'range', min: 4, max: 12, default: 8, byRaceDate: true }, daysPerWeek: [2, 3] },
  }
  const p = compareRules(ref(sr), { script: sr, skill: null })
  assert.deepEqual(p.constraints.daysPerWeek, [2, 3])
  assert.ok(!('durations' in p.constraints))
  assert.deepEqual(p.constraints.weeks, { kind: 'range', min: 4, max: 12, default: 8, byRaceDate: true })
  assert.deepEqual(p.constraints.seals, { script: { state: 'ok', ref: 'mastra:packages/nxt-strength-runners-script/src/data/phases.ts#PHASE_DISTRIBUTION_BY_CYCLE' } })
  assert.equal(p.divergent, 0)
  assert.deepEqual(p.copies, ['script'])
})

test('restrições: dias diferentes na skill viram ✕ com o valor da cópia', () => {
  const script = lift()
  const skill = clone(script)
  skill.origin = 'skill'
  skill.constraints.daysPerWeek = [2, 3, 4]
  const p = compareRules(ref(script), { script, skill })
  assert.deepEqual(p.constraints.seals.skill, { state: 'diff', text: 'dias 2, 3, 4', ref: 'agents:skills/nxt-lift-avancado/references/parametros.md' })
})

test('lesão: status bloqueado por região e regras por região da skill', () => {
  const script = lift({ generatorId: 'nxt-lift-avancado-lesao', kind: 'lesao' })
  script.exercises[0].injury = { ombro: { status: 'bloqueado' } }
  const skill = clone(script)
  skill.origin = 'skill'
  skill.exercises[0].injury = { ombro: { status: 'adaptar' }, joelho: { status: 'livre' } }
  skill.injuryRules = [{ region: 'ombro', category: 'Amplitude', text: 'até 90°' }]
  const p = compareRules(ref(script), { script, skill })
  assert.deepEqual([p.exercises[0].seals.lesao!.state, p.exercises[0].seals.lesao!.text], ['diff', 'bloqueado em —'])
  assert.equal(p.exercises[0].seals.skill!.state, 'ok', 'a skill não compara lesão: isso é da cópia lesão')
  assert.equal(p.injuryRules!.length, 1)
  assert.deepEqual(p.injuryRules![0].extraIn, ['lesao'])
  assert.equal(p.injuryRules![0].seals.script!.state, 'missing')
})

test('corrida: métodos por nome e templates por limitante × objetivo', () => {
  const run: ProductRules = {
    ...lift({ generatorId: 'nxt-run', product: 'running', tiers: [], exercises: [], splits: [], periodization: [] }),
    constraints: { weeks: { kind: 'race' } },
    running: {
      methods: [{ name: 'Easy Run', zone: 'base' }, { name: 'Fartlek' }],
      templates: [{ limitante: 'VO2max', objetivo: '5k10k', grids: { '3': ['Easy Run', '—'] } }],
    },
  }
  const skill = clone(run)
  skill.origin = 'skill'
  skill.running!.methods = [{ name: 'Easy Run' }]
  skill.running!.templates[0].grids['3'] = ['Long Run', '—']
  const p = compareRules(ref(run), { script: run, skill })
  assert.deepEqual(p.running!.methods.map((m) => m.seals.skill!.state), ['ok', 'missing'])
  assert.equal(p.running!.templates[0].seals.skill!.state, 'diff')
  assert.deepEqual(p.constraints.weeks, { kind: 'race' })
})

// ---------------------------------------------------------------------------
// catálogos das cópias
// ---------------------------------------------------------------------------

test('catálogos: vídeo (TS gerado e CSV), CURATED_EN do n8n e Apêndice D do validador', async () => {
  const mastra = await tmp('mastra')
  await mkdir(join(mastra, 'specs'), { recursive: true })
  await writeFile(join(mastra, 'specs/exercicios-unificados-com-videos.csv'), 'exercicio,grupo_muscular,Video_url,tier,video_url\nPeck Deck,PEITO,x,B,https://v/peck\n"Leg Press 45°",QUAD,,S,\n')
  assert.deepEqual(await readVideoCatalog(mastra), [
    { name: 'Peck Deck', slug: 'peck-deck', group: 'PEITO', video: 'https://v/peck' },
    { name: 'Leg Press 45°', slug: 'leg-press-45', group: 'QUAD', video: null },
  ])
  await mkdir(join(mastra, 'apps/nxt-agents/src/lib'), { recursive: true })
  await writeFile(
    join(mastra, 'apps/nxt-agents/src/lib/exercise-catalog.ts'),
    `export interface ExerciseEntry { name_canonical: string }\nexport const EXERCISE_CATALOG: ExerciseEntry[] = [\n  { "name_canonical": "Ab Wheel", "name_br": "Ab Wheel", "name_en": "ab wheel", "name_slug": "ab-wheel", "video_url": "https://v/ab", "group": "CORE" }\n];\n`,
  )
  assert.deepEqual(await readVideoCatalog(mastra), [{ name: 'Ab Wheel', slug: 'ab-wheel', group: 'CORE', video: 'https://v/ab', nameEn: 'ab wheel' }])

  const app = await tmp('app')
  const dir = join(app, 'apps/n8n-workflows/workflows/weight-training-free')
  await mkdir(dir, { recursive: true })
  const code = "const CURATED_EN = new Set([\n  'Battle Rope Plank',\n  'ab wheel',\n]);\nreturn items;"
  await writeFile(join(dir, 'nxt-app-weight-training-free-06-ai-parser.json'), JSON.stringify({ nodes: [{ name: 'ValidateCuratedList', parameters: { jsCode: code } }] }))
  assert.deepEqual(await readN8nCurated(app), ['Battle Rope Plank', 'ab wheel'])

  const vault = await tmp('vault')
  await mkdir(join(vault, '10-projects/nxt-training-agents/specs'), { recursive: true })
  await writeFile(
    join(vault, '10-projects/nxt-training-agents/specs/validator-prompt.md'),
    '# Apêndice D\n\n## D.3 — Avançado\n\n```\nSupino Reto com Barra | S | peito | LIVRE | barra |\nPeck Deck | B | peito | FIXO | maquina | Fly Machine\n```\n\n## D.4 — Warmup\n\n```\nCorda | A | cardio | BW |\n```\n',
  )
  assert.deepEqual(await readValidatorList(vault, 'D.3'), [
    { name: 'Supino Reto com Barra', tier: 'S', group: 'peito', type: 'LIVRE' },
    { name: 'Peck Deck', tier: 'B', group: 'peito', type: 'FIXO' },
  ])
  assert.equal(await readValidatorList(null, 'D.3'), null)
})

test('rulesReader: lê cada coisa uma vez por rodada e só lê o vault que recebeu', async () => {
  const agents = await tmp('agents')
  await cp(join(FX, 'agents'), agents, { recursive: true })
  const reader = rulesReader({ app: `${FX}app`, mastra: `${FX}mastra`, agents }, { vaultNxt: null })
  const [a, b] = await Promise.all([reader.script('nxt-lift-iniciante-lesao'), reader.script('nxt-lift-iniciante-lesao')])
  assert.equal(a, b)
  const c = await reader.copies('nxt-lift-iniciante-lesao')
  assert.equal(c.script, a)
  assert.equal(c.validador, null)
  assert.equal(c.skill!.origin, 'skill')
})
