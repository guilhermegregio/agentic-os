// Mock das regras. Base real: tier-lists, splits e periodização das skills nxt-lift-*
// (nxt-training-agents/skills/*/references), tier-list.ts/periodization.ts dos scripts
// (nxtapp-vps/packages/nxt-lift-*-script/src/data) e as planilhas em specs/*.xlsx.
// Divergências marcadas "real" foram conferidas nesses arquivos; as demais são mock.
import type { SealValue } from '~/components/ui'
import type { ProductId } from '~/lib/types'
import lesaoIniciante from './fixtures/lesao-iniciante.json'
import splitsIniciante from './fixtures/splits-iniciante.json'
import tiersAvancado from './fixtures/tiers-avancado.json'
import tiersIniciante from './fixtures/tiers-iniciante.json'
import tiersIntermediario from './fixtures/tiers-intermediario.json'
import videoCatalog from './fixtures/video-catalog.json'
import type {
  CatalogExercise,
  ExerciseType,
  GeneratorRef,
  GeneratorRules,
  InjuryRegion,
  InjuryRule,
  PeriodWeek,
  ProductRules,
  RuleExercise,
  RuleSource,
  RunMethod,
  RunTemplate,
  Seals,
  SplitVariation,
  Tier,
  TierRule,
} from './types'

const ok = (text?: string, ref?: string): SealValue => ({ state: 'ok', text, ref })
const diff = (text: string, ref?: string): SealValue => ({ state: 'diff', text, ref })
const miss = (text: string, ref?: string): SealValue => ({ state: 'missing', text, ref })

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

const lesaoByName = new Map(lesaoIniciante.map((l) => [l.name, l.injuries as RuleExercise['injuries']]))

/** Cópias divergentes por exercício (iniciante). */
const EX_SEALS: Record<string, Seals> = {
  'Mergulho no Banco BW': { planilha: diff('“Mergulho no Banco BW (Dips)”', 'nxt-lift-iniciante-v3.xlsx · ② TIER LIST') }, // real
  'Afundo BW': { planilha: diff('“Afundo BW (Lunge)”', 'nxt-lift-iniciante-v3.xlsx · ② TIER LIST') }, // real
  'Rotação no Cabo': { script: diff('tier A', 'nxt-lift-beginer-script/src/data/tier-list.ts') },
  'Push-up Déficit BW': { validador: miss('o validador não conhece este nome', 'skills/nxt-lift-iniciante/scripts/grade_runs.py') },
  'Remada Curvada DB': { n8n: diff('o n8n ainda filtra “Remada Curvada Barra”', 'nxt-app-weight-training-free-04') },
}

function exercises(raw: RawEx[], opts: { lesao: boolean; sources: RuleSource[] }): RuleExercise[] {
  return raw.map((r) => {
    const tier = (['S', 'A', 'B'].includes(r.tier) ? r.tier : 'B') as Tier
    const video = videoOf(r.name)
    const inj = lesaoByName.get(r.name)
    const extra = EX_SEALS[r.name] ?? {}
    const seals: Seals = {
      planilha: ok(),
      skill: ok(undefined, 'references/tier-list.md'),
      script: ok(undefined, 'src/data/tier-list.ts'),
      lesao: inj ? ok('está na tabela de substituições') : miss('não está na tabela de substituições por lesão', 'tier-list-substituicoes.md'), // real (63 de 66)
      video: video ? ok() : miss('sem vídeo no catálogo do app'),
      validador: ok(),
      ...extra,
    }
    for (const k of Object.keys(seals) as RuleSource[]) if (!opts.sources.includes(k)) delete seals[k]
    return {
      name: r.name,
      tier,
      type: (r.type as ExerciseType) ?? 'FIXO',
      group: groupName(r.group),
      factor: r.factor,
      complexity: (r.complexity as RuleExercise['complexity']) || 'Básica',
      pattern: r.pattern || undefined,
      obs: r.obs || undefined,
      ...(opts.lesao && inj ? { injuries: inj } : {}),
      video,
      seals,
    }
  })
}

// --- tiers ---------------------------------------------------------------------

const tiersBeginner: TierRule[] = [
  { tier: 'S', label: 'S · composto âncora', role: 'Leg Press, Puxada, Rosca Direta — sempre série reta (STRAIGHT) em sessões ≥ 60 min', reps: '8 → 10', rest: '120s', cadence: '3-0-1-0', seals: { planilha: diff('T1 com 6–8 reps', 'nxt-lift-iniciante-v3.xlsx · ③ PARÂMETROS'), skill: ok(), script: ok(), validador: ok() } }, // real
  { tier: 'A', label: 'A · semi-composto', role: 'entra nos bi-sets FIXO + LIVRE', reps: '10 → 12', rest: '30s intra · 90s inter', cadence: '3-0-1-0', seals: { planilha: ok('T2'), skill: ok(), script: ok(), validador: ok() } },
  { tier: 'B', label: 'B · isolamento', role: 'bi-set curto ou série reta no fim', reps: '12 → 15', rest: '15s intra · 60s inter', cadence: '2-0-1-0', seals: { planilha: ok('T3'), skill: ok(), script: ok(), validador: miss('validador não confere a cadência do B') } },
]

/** Intermediário e avançado: faixas de reps próprias (S 6→8, A 8→10, B 12→15). */
const tiersFor = (ref: GeneratorRef): TierRule[] =>
  /intermediario|avancado/.test(ref.id)
    ? tiersBeginner.map((x) => ({ ...x, reps: { S: '6 → 8', A: '8 → 10', B: '12 → 15' }[x.tier], rest: { S: '150s', A: '90s', B: '60s' }[x.tier], seals: { ...x.seals, planilha: ok(`T${'SAB'.indexOf(x.tier) + 1}`) } }))
    : tiersBeginner

// --- periodização --------------------------------------------------------------

const t = (s: string, a: string, b: string) => ({ S: s, A: a, B: b })

const periodBeginner: PeriodWeek[] = [
  { week: 1, phase: 'Adaptação Anatômica', volume: 'MEV (4–6 séries por grupo)', rir: t('3–4', '3–4', '3–4'), reps: t('8', '10', '12'), sets: t('3', '3', '3'), seals: { planilha: miss('a planilha v3 não tem a tabela de semanas'), skill: ok(), script: ok(), validador: ok() } },
  { week: 2, phase: 'Sobrecarga Inicial', volume: 'MEV (6 séries por grupo)', rir: t('3', '3', '3'), reps: t('8', '10', '12'), sets: t('4', '4', '3'), seals: { planilha: miss('sem tabela de semanas'), skill: ok(), script: ok(), validador: ok() } },
  {
    week: 3,
    phase: 'Consolidação',
    volume: 'MAV (8–10 séries por grupo)',
    rir: t('3', '2–3', '2'),
    reps: t('8–9', '10–11', '12–13'),
    sets: t('4', '4', '3'),
    seals: { planilha: miss('sem tabela de semanas'), skill: ok(), script: diff('usa RIR 2 em todos os tiers (skill: S em RIR 3)', 'periodization.ts · RIR_BY_WEEK'), validador: ok('aceita 2 ou 3') }, // real
    cellDiffs: [{ cell: 'rir.S', text: 'script: 2' }],
  },
  {
    week: 4,
    phase: 'Pico de Volume',
    volume: 'MAV (10–12 séries por grupo) · +1 série nos A/B',
    rir: t('3', '2–3', '2'),
    reps: t('9–10', '11–12', '13–15'),
    sets: t('4', '5', '5'),
    seals: { planilha: miss('sem tabela de semanas'), skill: ok(), script: diff('B com 4 séries e RIR 2 no S', 'periodization.ts · SERIES_BY_WEEK'), validador: ok() }, // real
    cellDiffs: [
      { cell: 'sets.B', text: 'script: 4' },
      { cell: 'rir.S', text: 'script: 2' },
    ],
  },
  {
    week: 5,
    phase: 'Pico de Intensidade',
    volume: 'MAV (10–12 séries por grupo)',
    rir: t('2', '2', '2'),
    reps: t('10', '12', '15'),
    sets: t('4', '4', '4'),
    seals: { planilha: miss('sem tabela de semanas'), skill: ok(), script: diff('B com 3 séries', 'periodization.ts · SERIES_BY_WEEK'), validador: ok() }, // real
    cellDiffs: [{ cell: 'sets.B', text: 'script: 3' }],
  },
  {
    week: 6,
    phase: 'Deload Ativo',
    deload: true,
    volume: '50% do volume · carga −10%',
    rir: t('3–4', '3–4', '3–4'),
    reps: t('6–7', '8', '10–12'),
    sets: t('4', '4', '4'),
    seals: { planilha: miss('sem tabela de semanas'), skill: diff('a tabela diz “50% do volume”, o texto diz “não cortar séries”', 'periodizacao.md'), script: ok('mantém séries, corta reps'), validador: miss('não confere se o deload reduz volume') }, // real
  },
]

const periodIntermediate: PeriodWeek[] = [
  { week: 1, phase: 'Acumulação / Base', volume: 'MEV (3 séries)', rir: t('3', '3', '3'), reps: t('6–8', '8–10', '12–15'), sets: t('3', '3', '3'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 2, phase: 'Intensificação', volume: 'MAV inicial (+1 série S)', rir: t('2', '2', '2'), reps: t('6–8', '8–10', '12–15'), sets: t('4', '3', '3'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 3, phase: 'Pico de Volume', volume: 'MAV (+1 série A/B)', rir: t('2', '1–2', '1'), reps: t('6–8', '8–10', '12–15'), sets: t('4', '4', '4'), seals: { planilha: diff('B em RIR 1–2'), skill: ok(), script: ok(), validador: ok() }, cellDiffs: [{ cell: 'rir.B', text: 'planilha: 1–2' }] },
  { week: 4, phase: 'Overreaching Controlado', volume: 'MRV (máximo)', rir: t('1', '0–1', '0'), reps: t('5–6', '8', '12'), sets: t('4', '4', '4'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 5, phase: 'Deload Estruturado', deload: true, volume: 'MEV (50% volume) · 60% da carga', rir: t('4', '4', '4'), reps: t('6', '8', '12'), sets: t('2', '2', '2'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
]

const periodAdvanced: PeriodWeek[] = [
  { week: 1, phase: 'Acumulação Base', volume: 'MEV (3 séries)', rir: t('3', '3', '3'), reps: t('6–8', '8–10', '12–15'), sets: t('3', '3', '3'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 2, phase: 'Acumulação +', volume: 'MAV (+1 série A)', rir: t('2–3', '2', '2'), reps: t('6–8', '8–10', '12–15'), sets: t('3', '4', '3'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 3, phase: 'Intensificação', volume: 'MAV (+1 S/A/B)', rir: t('2', '2', '1'), reps: t('5–6', '8', '12'), sets: t('4', '5', '4'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 4, phase: 'Pico', volume: 'MRV alto', rir: t('1', '1', '0'), reps: t('4–5', '6–8', '10–12'), sets: t('4', '5', '4'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
  { week: 5, phase: 'Realização', volume: 'MRV / técnicas', rir: t('1', '0–1', '0'), reps: t('3–5', '6–8', '10–12'), sets: t('4', '4', '4'), seals: { planilha: ok(), skill: ok(), script: diff('S em RIR 2'), validador: ok() }, cellDiffs: [{ cell: 'rir.S', text: 'script: 2' }] },
  { week: 6, phase: 'Deload (obrigatório)', deload: true, volume: 'MEV (50% volume, 2 séries)', rir: t('4', '4', '4'), reps: t('6', '8', '12'), sets: t('2', '2', '2'), seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok() } },
]

// --- splits --------------------------------------------------------------------

const SPLIT_SEALS: Record<string, Seals> = {
  '3x-v3': { planilha: diff('a variação 3 é “Full Body Glúteo”, com Hip Thrust no DIA A', 'nxt-lift-iniciante-v3.xlsx · 3x Semana') },
  '5x-v4': { script: miss('o script não tem esta variação (sorteia só entre 4)', 'src/data/splits.ts') },
  '6x-v5': { validador: diff('o validador espera 40 min; a skill diz 35–40') },
}

const splits = (raw: Omit<SplitVariation, 'seals'>[], sources: RuleSource[]): SplitVariation[] =>
  raw.map((v) => {
    const seals: Seals = { planilha: ok(), skill: ok(`${v.days.length} dias`), script: ok(), validador: ok(), ...SPLIT_SEALS[v.id] }
    for (const k of Object.keys(seals) as RuleSource[]) if (!sources.includes(k)) delete seals[k]
    return { ...v, seals }
  })

// --- lesões --------------------------------------------------------------------

const rule = (region: InjuryRegion, category: string, text: string, seals: Seals = {}): InjuryRule => ({ region, category, text, seals: { planilha: ok(), skill: ok(), script: ok(), validador: ok(), ...seals } })

const injuryRules: InjuryRule[] = [
  rule('joelho', 'Amplitude', 'Leg Press no máximo 90° de flexão · agachamento só até o paralelo · step-up com degrau de até 20 cm'),
  rule('joelho', 'Obrigatórios', 'Glute Bridge BW ou Hip Thrust BW em pelo menos 1 dia · Dead Bug BW em pelo menos 1 dia', { script: miss('o script não força o Dead Bug', 'nxt-lift-beginer-lesao-script'), validador: ok() }),
  rule('joelho', 'Evitar', 'Afundo para frente → Passada Reversa ou Step-up'),
  rule('joelho', 'Volume', 'Semana 1: MMII com 20–30% menos carga · 4 semanas no teto antes de subir carga', { validador: miss('não confere a redução da S1') }),
  rule('ombro', 'Amplitude', 'Supino até 90° · desenvolvimento até a altura dos olhos · puxada para antes do queixo'),
  rule('ombro', 'Obrigatórios', 'Face Pull na Polia em todo dia com empurrar ou puxar', { planilha: diff('“2× por semana”') }),
  rule('ombro', 'Evitar', 'Tríceps Francês DB → Tríceps Pulley Corda · Peck Deck → Crucifixo no Crossover'),
  rule('lombar', 'Amplitude', 'Remadas com apoio no peito · nada de flexão de tronco carregada'),
  rule('lombar', 'Evitar', 'Remada Curvada DB → Remada Articulada Máquina · Stiff com amplitude reduzida', { script: diff('troca por Remada Baixa Triângulo') }),
  rule('quadril', 'Amplitude', 'Leg Press sem passar de 90° de quadril · abdução/adução com carga leve'),
  rule('quadril', 'Obrigatórios', 'Glute Bridge BW em pelo menos 1 dia'),
]

// --- corrida -------------------------------------------------------------------

const P = (vo2: string, lt2: string, eco: string, mus: string) => ({ vo2, lt2, economia: eco, muscular: mus }) as RunMethod['priority']
const runSeals = (extra: Seals = {}): Seals => ({ planilha: ok(), skill: ok(), script: ok(), validador: ok(), n8n: ok(), ...extra })

// prioridades reais (nxt-run-produto.xlsx · ③ MÉTODOS POR LIMITANTE)
const runMethods: RunMethod[] = [
  { name: 'Easy Run', zone: 'Z1/Z2', format: '20–60 min contínuo', priority: P('P1', 'P1', 'P1', 'P1'), seals: runSeals() },
  { name: 'Long Run', zone: 'Z2 → Z3 final', format: 'Meia: 14–18 km · Maratona: até 32 km', priority: P('P1', 'P2', 'P2', 'P1'), seals: runSeals() },
  { name: 'VO2max Intervals', zone: 'Z5', format: '6–12 × 400m (rec. 200m)', priority: P('P1', 'P3', 'P2', '—'), seals: runSeals() },
  { name: 'Tempo Run', zone: 'Z4 / LT2', format: 'Iniciante 15–20 min', priority: P('P2', 'P1', 'P3', 'P2'), seals: runSeals() },
  { name: 'Cruise Intervals', zone: 'Z4 / LT2', format: '4–6 × 1 km', priority: P('P2', 'P1', 'P3', 'P2'), seals: runSeals({ script: diff('3–5 × 1 km') }) },
  { name: 'Hill Repeats', zone: 'Z4/Z5', format: '6–12 × 60–90s em subida', priority: P('P2', 'P2', 'P2', 'P1'), seals: runSeals() },
  { name: 'Progressivo', zone: 'Z2 → Z3/Z4', format: '30–60 min', priority: P('P2', 'P2', 'P2', 'P2'), seals: runSeals() },
  { name: 'Force Run', zone: 'Z3/Z4', format: '10–25 min em subida moderada', priority: P('P3', 'P2', 'P3', 'P1'), seals: runSeals({ script: miss('método não existe no script', 'nxt-run-script/src/data/methods.ts') }) },
  { name: 'Strides', zone: 'Z4–Z5 breve', format: '6–10 × 80–100m no fim do Easy', priority: P('P3', 'P3', 'P1', 'P3'), seals: runSeals() },
  { name: 'Hill Sprints', zone: 'Z5 neuromuscular', format: '6–10 × 8–12s', priority: P('P3', '—', 'P1', 'P2'), seals: runSeals() },
  { name: 'Drills', zone: 'Z1', format: '15–20 min · A-Skips · Ankling', priority: P('P3', 'P3', 'P1', 'P3'), seals: runSeals({ validador: miss('validador não reconhece Drills como sessão') }) },
  { name: 'Fartlek', zone: 'Z2–Z4', format: '30–50 min variado', priority: P('P2', 'P2', 'P3', 'P3'), seals: runSeals() },
  { name: 'Recovery Run', zone: 'Z1', format: '20–30 min, muito leve', priority: P('P3', 'P3', 'P3', 'P3'), seals: runSeals() },
  { name: 'Walk-Run', zone: 'Z1/Z2', format: 'S1: 30s corrida + 90s caminhada', priority: P('P1', '—', '—', '—'), seals: runSeals({ skill: diff('P1 também para “Saúde”') }) },
]

const OBJETIVOS = ['5k / 10k', 'Meia Maratona', 'Maratona', 'Do Zero', 'Saúde']
const runTemplates: RunTemplate[] = (['vo2', 'lt2', 'economia', 'muscular'] as const).flatMap((l) =>
  OBJETIVOS.map((o, i) => ({
    limitante: l,
    objetivo: o,
    weeks: o === 'Maratona' ? '16–20' : o === 'Meia Maratona' ? '12–16' : o === 'Do Zero' ? '8' : '8–12',
    sessions: o === 'Do Zero' ? '3×' : '3–5×',
    quality: { vo2: 'VO2max Intervals', lt2: 'Tempo Run', economia: 'Strides + Hill Sprints', muscular: 'Hill Repeats' }[l],
    seals: runSeals(l === 'economia' && i === 2 ? { planilha: diff('Long Run com Strides no fim') } : l === 'muscular' && i === 3 ? { script: miss('sem template no script (cai no VO2max)') } : {}),
  })),
)

// progressão real (nxt-run-produto.xlsx · ⑧ PROGRESSÃO DE VOLUME, modo contínuo)
const runWeeks: PeriodWeek[] = [
  ['Adaptação', '70% do MEV', 'Z1/Z2 apenas'],
  ['Adaptação', '85% do MEV', 'Z2 dominante'],
  ['Adaptação', '100% do MEV', 'Z2 + 1 qualidade leve'],
  ['Deload', '60% do MEV', 'Z1/Z2 apenas'],
  ['Desenvolvimento', '110% do MEV', 'Z2 + 1 qualidade'],
  ['Desenvolvimento', '120% do MEV', 'Z2 + 1–2 qualidades'],
  ['Desenvolvimento', '130% do MEV', 'Z2 + 2 qualidades'],
  ['Deload', '70% do MEV', 'Z1/Z2 apenas'],
].map(([phase, volume, intens], i) => ({
  week: i + 1,
  phase,
  deload: phase === 'Deload',
  volume: `${volume} · ${intens}`,
  rir: t('—', '—', '—'),
  reps: t('—', '—', '—'),
  sets: t('—', '—', '—'),
  seals: runSeals(i === 6 ? { script: diff('125% do MEV') } : {}),
}))

// --- geradores -----------------------------------------------------------------

const LIFT_SOURCES: RuleSource[] = ['planilha', 'skill', 'script', 'lesao', 'video', 'validador', 'n8n']
const LESAO_SOURCES: RuleSource[] = ['planilha', 'skill', 'script', 'video', 'validador']

export const generatorsByProduct: Record<ProductId, GeneratorRef[]> = {
  'weight-training': [
    { id: 'nxt-lift-iniciante', label: 'Iniciante', kind: 'base', weeks: 6 },
    { id: 'nxt-lift-iniciante-lesao', label: 'Iniciante com lesão', kind: 'lesao', weeks: 6 },
    { id: 'nxt-lift-intermediario', label: 'Intermediário', kind: 'base', weeks: 5 },
    { id: 'nxt-lift-intermediario-lesao', label: 'Intermediário com lesão', kind: 'lesao', weeks: 5 },
    { id: 'nxt-lift-avancado', label: 'Avançado', kind: 'base', weeks: 6 },
    { id: 'nxt-lift-avancado-lesao', label: 'Avançado com lesão', kind: 'lesao', weeks: 6 },
  ],
  'strength-runners': [{ id: 'nxt-strength-runners', label: 'Força para corredores', kind: 'base', weeks: 4 }],
  running: [{ id: 'nxt-run', label: 'Corrida', kind: 'base', weeks: 'race' }],
}

const rawSplits = splitsIniciante as Omit<SplitVariation, 'seals'>[]

function buildRules(product: ProductId, ref: GeneratorRef): GeneratorRules {
  const lesao = ref.kind === 'lesao'
  const sources = lesao ? LESAO_SOURCES : LIFT_SOURCES
  if (product === 'running')
    return { ...ref, product, sources: ['planilha', 'skill', 'script', 'validador', 'n8n'], tiers: [], exercises: [], splits: [], periodization: runWeeks, methods: runMethods, templates: runTemplates }
  const raw = (ref.id.includes('intermediario') ? tiersIntermediario : ref.id.includes('avancado') ? tiersAvancado : tiersIniciante) as RawEx[]
  const pool = product === 'strength-runners' ? raw.filter((r) => /Quadr|Isquio|Panturr|Core/i.test(r.group)) : raw
  return {
    ...ref,
    product,
    sources,
    tiers: tiersFor(ref).map((x) => ({ ...x, seals: Object.fromEntries(Object.entries(x.seals).filter(([k]) => sources.includes(k as RuleSource))) })),
    exercises: exercises(pool, { lesao, sources }),
    splits: product === 'strength-runners' ? splits(rawSplits.filter((s) => s.freq <= 3), sources) : splits(rawSplits, sources),
    periodization: ref.weeks === 5 ? periodIntermediate : ref.id.includes('avancado') ? periodAdvanced : product === 'strength-runners' ? periodBeginner.slice(0, 4) : periodBeginner,
    ...(lesao ? { injuries: injuryRules } : {}),
  }
}

export function rulesMock(product: ProductId, generator?: string): ProductRules {
  const gens = generatorsByProduct[product]
  const ref = gens.find((g) => g.id === generator) ?? gens[0]
  return { product, generators: gens, rules: buildRules(product, ref) }
}

/** Catálogo do app para o autocomplete: nomes das tier-lists + extras, com ou sem vídeo. */
export const catalogMock: CatalogExercise[] = (() => {
  const all = new Map<string, CatalogExercise>()
  for (const r of [...tiersIniciante, ...tiersIntermediario, ...tiersAvancado] as RawEx[]) all.set(r.name, { name: r.name, slug: slug(r.name), group: groupName(r.group), video: videoOf(r.name) })
  for (const v of videoCatalog) if (!all.has(v.name)) all.set(v.name, { name: v.name, slug: v.name_slug, group: '—', video: v.video_url })
  for (const [name, group] of [
    ['Agachamento Sumô DB', 'Quadríceps'],
    ['Remada Cavalinho', 'Costas'],
    ['Leg Press Unilateral', 'Quadríceps'],
    ['Pullover no Cabo', 'Costas'],
    ['Elevação Frontal DB', 'Ombros'],
  ])
    all.set(name, { name, slug: slug(name), group, video: name === 'Pullover no Cabo' ? 'https://www.youtube.com/shorts/Lgr9JqdRp3M' : null })
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt'))
})()
