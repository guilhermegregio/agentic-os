// Mock das regras (só com `?mock=1`/`VITE_MOCK=1`), no mesmo formato do
// `GET /api/products/:id/rules`. Base: tier-lists, splits e periodização das skills
// nxt-lift-* e dos scripts; as divergências são de exemplo.
import type { ProductId, WeeksRule } from '~/lib/types'
import lesaoIniciante from './fixtures/lesao-iniciante.json'
import splitsIniciante from './fixtures/splits-iniciante.json'
import tiersAvancado from './fixtures/tiers-avancado.json'
import tiersIniciante from './fixtures/tiers-iniciante.json'
import tiersIntermediario from './fixtures/tiers-intermediario.json'
import videoCatalog from './fixtures/video-catalog.json'
import type {
  CatalogExercise,
  CopyId,
  GeneratorRef,
  GeneratorRules,
  InjuryMark,
  InjuryRule,
  PeriodWeek,
  Phase,
  RuleExercise,
  RulesView,
  RunningMethod,
  RunningTemplate,
  Seal,
  Seals,
  Split,
  TierRule,
} from './types'

const ok = (text?: string, ref?: string): Seal => ({ state: 'ok', ...(text ? { text } : {}), ...(ref ? { ref } : {}) })
const diff = (text: string, ref?: string): Seal => ({ state: 'diff', text, ...(ref ? { ref } : {}) })
const miss = (text: string, ref?: string): Seal => ({ state: 'missing', text, ...(ref ? { ref } : {}) })
const only = (s: Seals, copies: CopyId[]): Seals => Object.fromEntries(Object.entries(s).filter(([k]) => copies.includes(k as CopyId)))

// --- catálogo de vídeos (nomes reais do app) -------------------------------------

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

const videos = new Map(videoCatalog.map((v) => [v.name, v.video_url]))
/** Sem vídeo no catálogo do app (mock): o card sai sem o botão de vídeo. */
const NO_VIDEO = new Set(['Rosca Concentrada', 'Elevação Lateral Máquina', 'Push-up Déficit BW', 'Rotação no Cabo', 'Abdução Quadril Máquina'])
const videoOf = (name: string) => (NO_VIDEO.has(name) ? null : (videos.get(name) ?? `https://www.youtube.com/shorts/${slug(name).slice(0, 11)}`))

// --- exercícios ----------------------------------------------------------------

type RawEx = { name: string; tier: string; type: string; group: string; factor: number; complexity: string; pattern: string; obs: string }

const groupName = (g: string) =>
  g
    .split('(')[0]
    .trim()
    .replace(/ E /g, ' e ')
    .replace(/^Isquiotibiais e Glúteos$/, 'Isquios e Glúteos')
    .replace(/^Core Dinâmico$/, 'Core')

const lesaoByName = new Map(lesaoIniciante.map((l) => [l.name, l.injuries as Record<string, InjuryMark>]))

/** Cópias divergentes por exercício (exemplos). */
const EX_SEALS: Record<string, Seals> = {
  'Rotação no Cabo': { script: diff('tier A', 'mastra:packages/nxt-lift-beginer-script/src/data/tier-list.ts#CATALOG') },
  'Push-up Déficit BW': { validador: miss('o validador não conhece este nome', 'agents:skills/nxt-lift-iniciante/scripts/grade_runs.py') },
  'Remada Curvada DB': { n8n: diff('o n8n ainda filtra “Remada Curvada Barra”', 'app:apps/n8n-workflows/…/06-ai-parser.json#CURATED_EN') },
  'Elevação Lateral Máquina': { skill: miss('não está na skill (só no script)', 'agents:skills/nxt-lift-iniciante/references/tier-list.md') },
}

function exercises(raw: RawEx[], opts: { lesao: boolean; copies: CopyId[] }): RuleExercise[] {
  return raw.map((r) => {
    const video = videoOf(r.name)
    const inj = lesaoByName.get(r.name)
    const seals: Seals = {
      skill: ok(undefined, 'agents:references/tier-list.md'),
      script: ok(undefined, 'mastra:src/data/tier-list.ts#CATALOG'),
      lesao: inj ? ok() : miss('não está na tabela de substituições por lesão', 'agents:tier-list-substituicoes.md'),
      video: video ? ok() : miss('sem vídeo no catálogo do app'),
      validador: ok(),
      ...EX_SEALS[r.name],
    }
    return {
      id: slug(r.name),
      name: r.name,
      tier: ['S', 'A', 'B'].includes(r.tier) ? r.tier : 'B',
      type: r.type || undefined,
      group: groupName(r.group),
      factor: r.factor,
      complexity: r.complexity || undefined,
      pattern: r.pattern || undefined,
      obs: r.obs || undefined,
      ...(opts.lesao && inj ? { injury: inj } : {}),
      video,
      seals: only(seals, opts.copies),
    }
  })
}

// --- tiers ---------------------------------------------------------------------

const tiersBeginner: TierRule[] = [
  { tier: 'S', label: 'composto âncora', role: 'Leg Press, Puxada, Rosca Direta — sempre série reta em sessões ≥ 60 min', reps: '8 → 10', rest: '120s', cadence: '3-0-1-0', seals: { skill: diff('rest 90–120s'), script: ok(), validador: ok() } },
  { tier: 'A', label: 'semi-composto', role: 'entra nos bi-sets FIXO + LIVRE', reps: '10 → 12', rest: '30s intra · 90s inter', cadence: '3-0-1-0', seals: { skill: ok(), script: ok(), validador: ok() } },
  { tier: 'B', label: 'isolamento', role: 'bi-set curto ou série reta no fim', reps: '12 → 15', rest: '15s intra · 60s inter', cadence: '2-0-1-0', seals: { skill: ok(), script: ok(), validador: miss('o validador não confere a cadência do B') } },
]

const tiersFor = (id: string): TierRule[] =>
  /intermediario|avancado/.test(id)
    ? tiersBeginner.map((x) => ({ ...x, reps: { S: '6 → 8', A: '8 → 10', B: '12 → 15' }[x.tier], rest: { S: '150s', A: '90s', B: '60s' }[x.tier] }))
    : tiersBeginner

// --- fases e periodização ------------------------------------------------------

type Row = [phase: string, volume: string, rir: string[], reps: string[], sets: string[], seals?: Seals, cellDiffs?: [string, string][]]

function period(rows: Row[], deloadName: RegExp | null): { phases: Phase[]; weeks: PeriodWeek[] } {
  const phases: Phase[] = []
  const weeks = rows.map(([name, volume, rir, reps, sets, seals, cd], i): PeriodWeek => {
    const id = slug(name)
    const deload = !!deloadName?.test(name)
    if (!phases.some((p) => p.id === id)) phases.push({ id, name, deload })
    return {
      week: i + 1,
      phaseId: id,
      volume,
      byTier: Object.fromEntries(['S', 'A', 'B'].map((t, j) => [t, { sets: sets[j], reps: reps[j], rir: rir[j] }])),
      deload,
      seals: seals ?? { skill: ok(), script: ok(), validador: ok() },
      cellDiffs: (cd ?? []).map(([cell, text]) => ({ cell, text })),
    }
  })
  return { phases, weeks }
}

const all = (v: string) => [v, v, v]
const sv = (extra: Seals = {}): Seals => ({ skill: ok(), script: ok(), validador: ok(), ...extra })

const periodBeginner = period(
  [
    ['Adaptação Anatômica', 'MEV (4–6 séries por grupo)', all('3–4'), ['8', '10', '12'], all('3')],
    ['Sobrecarga Inicial', 'MEV (6 séries por grupo)', all('3'), ['8', '10', '12'], ['4', '4', '3']],
    ['Consolidação', 'MAV (8–10 séries por grupo)', ['3', '2–3', '2'], ['8–9', '10–11', '12–13'], ['4', '4', '3'], sv({ script: diff('RIR 2 em todos os tiers (fonte: S em RIR 3)') }), [['S.rir', 'script: 2']]],
    ['Pico de Volume', 'MAV (10–12 séries por grupo)', ['3', '2–3', '2'], ['9–10', '11–12', '13–15'], ['4', '5', '5'], sv({ script: diff('B com 4 séries e RIR 2 no S') }), [['B.sets', 'script: 4'], ['S.rir', 'script: 2']]],
    ['Pico de Intensidade', 'MAV (10–12 séries por grupo)', all('2'), ['10', '12', '15'], all('4'), sv({ script: diff('B com 3 séries') }), [['B.sets', 'script: 3']]],
    ['Deload Ativo', '50% do volume · carga −10%', all('3–4'), ['6–7', '8', '10–12'], all('4'), sv({ validador: miss('não confere se o deload reduz volume') })],
  ],
  /deload/i,
)

const periodIntermediate = period(
  [
    ['Acumulação', 'MEV (3 séries)', all('3'), ['6–8', '8–10', '12–15'], all('3')],
    ['Intensificação', 'MAV inicial (+1 série S)', all('2'), ['6–8', '8–10', '12–15'], ['4', '3', '3']],
    ['Pico de Volume', 'MAV (+1 série A/B)', ['2', '1–2', '1'], ['6–8', '8–10', '12–15'], all('4')],
    ['Overreaching Controlado', 'MRV (máximo)', ['1', '0–1', '0'], ['5–6', '8', '12'], all('4')],
    ['Deload Estruturado', 'MEV (50% volume) · 60% da carga', all('4'), ['6', '8', '12'], all('2')],
  ],
  /deload/i,
)

const periodAdvanced = period(
  [
    ['Acumulação Base', 'MEV (3 séries)', all('3'), ['6–8', '8–10', '12–15'], all('3')],
    ['Acumulação +', 'MAV (+1 série A)', ['2–3', '2', '2'], ['6–8', '8–10', '12–15'], ['3', '4', '3']],
    ['Intensificação', 'MAV (+1 S/A/B)', ['2', '2', '1'], ['5–6', '8', '12'], ['4', '5', '4']],
    ['Pico', 'MRV alto', ['1', '1', '0'], ['4–5', '6–8', '10–12'], ['4', '5', '5'], sv({ script: diff('B com 4 séries na S4') }), [['B.sets', 'script: 4']]],
    ['Realização', 'MRV / técnicas', ['1', '0–1', '0'], ['3–5', '6–8', '10–12'], all('4')],
    ['Deload', 'MEV (50% volume, 2 séries)', all('4'), ['6', '8', '12'], all('2')],
  ],
  /deload/i,
)

/** Força p/ Corredores: fases por ciclo, sem deload. */
const periodRunners: { phases: Phase[]; weeks: PeriodWeek[] } = (() => {
  const phases: Phase[] = [
    { id: 'base', name: 'BASE', deload: false },
    { id: 'intensificacao', name: 'INTENSIFICACAO', deload: false },
    { id: 'transformacao', name: 'TRANSFORMACAO', deload: false },
    { id: 'polimento', name: 'POLIMENTO', deload: false },
  ]
  const seq: [string, string][] = [
    ['base', 'medio'],
    ['base', 'medio'],
    ['base', 'alto'],
    ['intensificacao', 'alto'],
    ['intensificacao', 'medio'],
    ['transformacao', 'medio'],
    ['transformacao', 'medio'],
    ['polimento', 'baixo'],
  ]
  const weeks = seq.map(([phaseId, volume], i): PeriodWeek => ({ week: i + 1, phaseId, volume, byTier: {}, deload: false, seals: { script: ok() }, cellDiffs: [] }))
  return { phases, weeks }
})()

// --- splits --------------------------------------------------------------------

type RawSplit = { id: string; freq: number; n: number; name: string; archetype: string; minutes: string; days: { label: string; exercises: string[] }[]; unknown: string[] }

const SPLIT_SEALS: Record<string, Seals> = {
  '5x-v4': { script: miss('o script não tem esta variação (sorteia só entre 4)', 'mastra:src/data/splits.ts') },
  '6x-v5': { validador: diff('o validador espera 40 min; a skill diz 35–40') },
}

const splits = (raw: RawSplit[], copies: CopyId[]): Split[] =>
  raw.map((v) => ({
    id: v.id,
    freq: v.freq,
    name: `V${v.n} · ${v.name}`,
    archetype: v.archetype,
    days: v.days,
    outsideCurated: v.unknown,
    seals: only({ skill: v.unknown.length ? diff(`fora da lista curada: ${v.unknown.join(', ')}`) : ok(`${v.days.length} dias`), script: ok(), validador: ok(), ...SPLIT_SEALS[v.id] }, copies),
  }))

// --- lesões --------------------------------------------------------------------

const rule = (region: string, category: string, text: string, seals: Seals = {}): InjuryRule => ({ region, category, text, seals: { skill: ok(), script: ok(), validador: ok(), ...seals } })

const injuryRules: InjuryRule[] = [
  rule('joelho', 'Amplitude', 'Leg Press no máximo 90° de flexão · agachamento só até o paralelo · step-up com degrau de até 20 cm'),
  rule('joelho', 'Obrigatórios', 'Glute Bridge BW ou Hip Thrust BW em pelo menos 1 dia · Dead Bug BW em pelo menos 1 dia', { script: miss('o script não força o Dead Bug') }),
  rule('joelho', 'Evitar', 'Afundo para frente → Passada Reversa ou Step-up'),
  rule('ombro', 'Amplitude', 'Supino até 90° · desenvolvimento até a altura dos olhos · puxada para antes do queixo'),
  rule('ombro', 'Obrigatórios', 'Face Pull na Polia em todo dia com empurrar ou puxar', { skill: diff('“2× por semana”') }),
  rule('lombar', 'Evitar', 'Remada Curvada DB → Remada Articulada Máquina · Stiff com amplitude reduzida', { script: diff('troca por Remada Baixa Triângulo') }),
  rule('quadril', 'Obrigatórios', 'Glute Bridge BW em pelo menos 1 dia'),
]

// --- corrida -------------------------------------------------------------------

const runSeals = (extra: Seals = {}): Seals => ({ skill: ok(), script: ok(), ...extra })

const runMethods: RunningMethod[] = [
  ['Easy Run', 'base'],
  ['Long Run', 'base'],
  ['VO2max Intervals', 'vo2'],
  ['Tempo Run', 'lt2'],
  ['Cruise Intervals', 'lt2'],
  ['Hill Repeats', 'vo2'],
  ['Strides', 'neuromuscular'],
  ['Hill Sprints', 'neuromuscular'],
  ['Recovery Run', 'base'],
].map(([name, zone], i) => ({ name, zone, seals: runSeals(i === 4 ? { skill: diff('3–5 × 1 km') } : {}) }))

const LIMITANTES = ['VO2max', 'LT2', 'Economia', 'Muscular']
const OBJETIVOS = ['5k10k', 'meia', 'maratona', 'peso', 'zero']
const QUALITY: Record<string, string> = { VO2max: 'VO2max Intervals', LT2: 'Tempo Run', Economia: 'Strides', Muscular: 'Hill Repeats' }

const runTemplates: RunningTemplate[] = LIMITANTES.flatMap((l) =>
  OBJETIVOS.map((o, i) => ({
    limitante: l,
    objetivo: o,
    p1: QUALITY[l],
    p2: o === 'maratona' || o === 'meia' ? 'Long Run' : 'Easy Run',
    p3: l === 'Economia' ? 'Hill Sprints' : 'Strides',
    grids: { '3': ['Easy Run', '—', QUALITY[l], '—', 'Easy Run', 'Long Run', '—'] },
    kmRange: { '3': o === 'maratona' ? '35–45' : '20–25' },
    seals: runSeals(i === 2 && l === 'Muscular' ? { skill: miss('sem este template na skill') } : {}),
  })),
)

// --- geradores -----------------------------------------------------------------

const LIFT: CopyId[] = ['skill', 'script', 'lesao', 'video', 'validador', 'n8n']
const LESAO: CopyId[] = ['skill', 'script', 'lesao', 'video', 'validador']
const fixed = (n: number): WeeksRule => ({ kind: 'fixed', n })

export const generatorsByProduct: Record<ProductId, GeneratorRef[]> = {
  'weight-training': [
    { id: 'nxt-lift-iniciante', label: 'Musculação — iniciante', kind: 'base', origin: 'fonte-unica', weeks: fixed(6) },
    { id: 'nxt-lift-iniciante-lesao', label: 'Musculação — iniciante com lesão', kind: 'lesao', origin: 'script', weeks: fixed(6) },
    { id: 'nxt-lift-intermediario', label: 'Musculação — intermediário', kind: 'base', origin: 'script', weeks: fixed(5) },
    { id: 'nxt-lift-intermediario-lesao', label: 'Musculação — intermediário com lesão', kind: 'lesao', origin: 'script', weeks: fixed(5) },
    { id: 'nxt-lift-avancado', label: 'Musculação — avançado', kind: 'base', origin: 'script', weeks: fixed(6) },
    { id: 'nxt-lift-avancado-lesao', label: 'Musculação — avançado com lesão', kind: 'lesao', origin: 'script', weeks: fixed(6) },
  ],
  'strength-runners': [{ id: 'nxt-strength-runners', label: 'Força para Corredores', kind: 'base', origin: 'script', weeks: { kind: 'range', min: 4, max: 12, default: 8, byRaceDate: true } }],
  running: [{ id: 'nxt-run', label: 'Corrida', kind: 'base', origin: 'script', weeks: { kind: 'race' } }],
}

const NOTICE = { 'fonte-unica': 'as regras vêm da fonte única do gerador', script: 'ainda sem fonte única: mostrando o script, que é o que gera o treino' } as const

const divergentOf = (g: Omit<GeneratorRules, 'divergent' | 'counts' | 'outsideCurated'>) => {
  const rows: { seals: Seals }[] = [...g.tiers, ...g.exercises, ...g.splits, ...g.periodization, { seals: g.constraints.seals }, ...(g.injuryRules ?? []), ...(g.running?.methods ?? []), ...(g.running?.templates ?? [])]
  const counts: GeneratorRules['counts'] = {}
  for (const r of rows)
    for (const [k, s] of Object.entries(r.seals)) {
      const c = (counts[k as CopyId] ??= { ok: 0, diff: 0, missing: 0 })
      c[s!.state === 'ok' ? 'ok' : s!.state]++
    }
  return { divergent: rows.filter((r) => Object.values(r.seals).some((s) => s && s.state !== 'ok')).length, counts }
}

function buildRules(product: ProductId, ref: GeneratorRef): GeneratorRules {
  const base = { id: ref.id, label: ref.label, kind: ref.kind, origin: ref.origin, notice: NOTICE[ref.origin] }
  let g: Omit<GeneratorRules, 'divergent' | 'counts' | 'outsideCurated'>
  if (product === 'running') {
    g = { ...base, copies: ['skill', 'script'], tiers: [], exercises: [], splits: [], phases: ['base', 'especifico', 'pico', 'taper', 'prova'].map((n) => ({ id: n, name: n, deload: false })).concat({ id: 'deload', name: 'deload', deload: true }), periodization: [], constraints: { weeks: { kind: 'race' }, seals: runSeals() }, running: { methods: runMethods, templates: runTemplates } }
  } else if (product === 'strength-runners') {
    const raw = (tiersIniciante as RawEx[]).filter((r) => /Quadr|Isquio|Panturr|Core/i.test(r.group))
    g = {
      ...base,
      copies: ['script'],
      tiers: [
        { tier: 'S', label: 'T1 (âncora)', role: 'compostos bilaterais pesados — hinge e squat', seals: { script: ok() } },
        { tier: 'A', label: 'T2 (secundário)', role: 'unilaterais, isquios, glúteo, puxada', seals: { script: ok() } },
        { tier: 'B', label: 'T3 (acessório)', role: 'panturrilha, tibial, core, prehab', seals: { script: ok() } },
      ],
      exercises: exercises(raw, { lesao: false, copies: ['script'] }),
      splits: [],
      phases: periodRunners.phases,
      periodization: periodRunners.weeks,
      constraints: { weeks: ref.weeks ?? undefined, daysPerWeek: [2, 3], durations: [30, 45, 60, 90], seals: { script: ok() } },
    }
  } else {
    const lesao = ref.kind === 'lesao'
    const copies = lesao ? LESAO : LIFT
    const raw = (ref.id.includes('intermediario') ? tiersIntermediario : ref.id.includes('avancado') ? tiersAvancado : tiersIniciante) as RawEx[]
    const p = ref.id.includes('intermediario') ? periodIntermediate : ref.id.includes('avancado') ? periodAdvanced : periodBeginner
    g = {
      ...base,
      copies,
      tiers: tiersFor(ref.id).map((x) => ({ ...x, seals: only(x.seals, copies) })),
      exercises: exercises(raw, { lesao, copies }),
      splits: splits(splitsIniciante as RawSplit[], copies),
      phases: p.phases,
      periodization: p.weeks,
      constraints: { weeks: ref.weeks ?? undefined, daysPerWeek: [2, 3, 4, 5, 6], durations: ref.id.includes('avancado') ? [60, 75, 90] : [30, 45, 60, 75], seals: { skill: ok(), script: ok() } },
      ...(lesao ? { injuryRules } : {}),
    }
  }
  const outsideCurated = g.splits.flatMap((s) => s.outsideCurated.map((name) => ({ name, where: `split ${s.id}` })))
  return { ...g, ...divergentOf(g), outsideCurated }
}

export function rulesMock(product: ProductId, generator?: string): RulesView {
  const gens = generatorsByProduct[product]
  const ref = gens.find((g) => g.id === generator) ?? gens[0]
  return { product, root: 'main', generators: gens, generator: buildRules(product, ref) }
}

/** Catálogo do app para o autocomplete: nomes das tier-lists + extras, com ou sem vídeo. */
export const catalogMock: CatalogExercise[] = (() => {
  const list = new Map<string, CatalogExercise>()
  for (const r of [...tiersIniciante, ...tiersIntermediario, ...tiersAvancado] as RawEx[]) list.set(r.name, { name: r.name, slug: slug(r.name), group: groupName(r.group), video: videoOf(r.name) })
  for (const v of videoCatalog) if (!list.has(v.name)) list.set(v.name, { name: v.name, slug: v.name_slug, video: v.video_url })
  for (const [name, group] of [
    ['Agachamento Sumô DB', 'Quadríceps'],
    ['Remada Cavalinho', 'Costas'],
    ['Leg Press Unilateral', 'Quadríceps'],
    ['Pullover no Cabo', 'Costas'],
    ['Elevação Frontal DB', 'Ombros'],
  ])
    list.set(name, { name, slug: slug(name), group, video: name === 'Pullover no Cabo' ? 'https://www.youtube.com/shorts/Lgr9JqdRp3M' : null })
  return [...list.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt'))
})()
