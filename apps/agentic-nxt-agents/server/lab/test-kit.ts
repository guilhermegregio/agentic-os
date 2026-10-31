// Regras e plano falsos para os testes do Lab, sem tocar os repos NXT. Os números são os
// que `rulesFromScript` extrai da main (iniciante 6 semanas com deload na S6,
// intermediário 5, avançado 6; Força p/ Corredores 4..12 sem deload e só 2 ou 3 dias;
// Corrida pela data da prova, com deload).
import type { PeriodWeek, Phase, ProductRules } from '@agentic-os/nxt-domain'
import type { PlanOf, RulesOf } from './cycle.js'
import { weeksUntil, type ScriptPlan } from './runners/script-worker.js'
import type { Runner } from './types.js'

const all = (sets: string, reps: string | undefined, rir: string) => ({ sets, ...(reps ? { reps } : {}), rir })

const base = (generatorId: string, product: string, phases: Phase[], periodization: PeriodWeek[], constraints: ProductRules['constraints'], extra: Partial<ProductRules> = {}): ProductRules => ({
  generatorId,
  product,
  kind: generatorId.endsWith('-lesao') ? 'lesao' : 'base',
  origin: 'script',
  sources: [],
  tiers: [],
  exercises: [
    { id: 'leg-press-45', name: 'Leg Press 45°', tier: 'S' },
    { id: 'supino-vertical-maquina', name: 'Supino Vertical Máquina', tier: 'A' },
    { id: 'elevacao-lateral-db', name: 'Elevação Lateral DB', tier: 'B' },
    { id: 'prancha-frontal-bw', name: 'Prancha Frontal BW', tier: 'ISO' },
  ],
  splits: [],
  phases,
  periodization,
  constraints,
  unparsed: [],
  ...extra,
})

const INICIANTE: [string, string, Record<string, ReturnType<typeof all>>][] = [
  ['Adaptação Anatômica', 'adaptacao-anatomica', { S: all('3', '8', '3'), A: all('3', '10', '3'), B: all('3', '12', '3') }],
  ['Sobrecarga Inicial', 'sobrecarga-inicial', { S: all('4', '8', '3'), A: all('4', '10', '3'), B: all('3', '12', '3') }],
  ['Consolidação', 'consolidacao', { S: all('4', '9', '2'), A: all('4', '11', '2'), B: all('3', '13', '2') }],
  ['Pico de Volume', 'pico-de-volume', { S: all('4', '10', '2'), A: all('5', '11', '2'), B: all('4', '14', '2') }],
  ['Pico de Intensidade', 'pico-de-intensidade', { S: all('4', '10', '2'), A: all('4', '12', '2'), B: all('3', '15', '2') }],
  ['Deload Ativo', 'deload-ativo', { S: all('4', '7', '3'), A: all('4', '8', '3'), B: all('3', '11', '3') }],
]
const INTERMEDIARIO: [string, string, Record<string, ReturnType<typeof all>>][] = [
  ['Acumulação', 'acumulacao', { S: all('3', undefined, '3'), A: all('3', undefined, '3'), B: all('3', undefined, '3') }],
  ['Intensificação', 'intensificacao', { S: all('4', undefined, '2'), A: all('3', undefined, '2'), B: all('3', undefined, '2') }],
  ['Pico de Volume', 'pico-de-volume', { S: all('4', undefined, '2'), A: all('5', undefined, '1-2'), B: all('5', undefined, '1') }],
  ['Overreaching Controlado', 'overreaching-controlado', { S: all('4', undefined, '1'), A: all('5', undefined, '0-1'), B: all('5', undefined, '0') }],
  ['Deload Estruturado', 'deload-estruturado', { S: all('2', undefined, '4'), A: all('2', undefined, '4'), B: all('2', undefined, '4') }],
]

function lift(id: string, rows: typeof INICIANTE, durations: number[]): ProductRules {
  return base(
    id,
    'weight-training',
    rows.map(([name, pid]) => ({ id: pid, name, deload: /deload/i.test(name) })),
    rows.map(([, pid, byTier], i) => ({ week: i + 1, phaseId: pid, byTier })),
    { weeks: { kind: 'fixed', n: rows.length }, daysPerWeek: [2, 3, 4, 5, 6], durations },
  )
}

const SR_PHASES: Phase[] = ['BASE', 'INTENSIFICACAO', 'TRANSFORMACAO', 'POLIMENTO'].map((p) => ({ id: p.toLowerCase(), name: p, deload: false, params: { sets_per_exercise: 3 } }))
const SR_DIST: Record<number, number[]> = { 4: [1, 2, 1, 0], 6: [2, 2, 1, 1], 8: [2, 3, 2, 1], 12: [3, 4, 4, 1] }
const RUN_PHASES: Phase[] = ['base', 'especifico', 'pico', 'taper', 'prova', 'deload'].map((p) => ({ id: p, name: p, deload: p === 'deload' }))

export const FAKE_RULES: Record<string, ProductRules> = {
  'nxt-lift-iniciante': lift('nxt-lift-iniciante', INICIANTE, [30, 45, 60, 75]),
  'nxt-lift-intermediario': lift('nxt-lift-intermediario', INTERMEDIARIO, [30, 45, 60, 75, 90]),
  'nxt-lift-avancado': lift('nxt-lift-avancado', INICIANTE, [60, 75, 90]),
  'nxt-strength-runners': base('nxt-strength-runners', 'strength-runners', SR_PHASES, [], { weeks: { kind: 'range', min: 4, max: 12, default: 8, byRaceDate: true }, daysPerWeek: [2, 3], durations: [30, 45, 60, 90] }),
  'nxt-run': base('nxt-run', 'running', RUN_PHASES, [], { weeks: { kind: 'race' } }),
}

export const fakeRules: RulesOf = async (_roots, id) => {
  const r = FAKE_RULES[id] ?? FAKE_RULES[id.replace(/-lesao$/, '')]
  if (!r) throw new Error(`sem regra falsa para ${id}`)
  return structuredClone({ ...r, generatorId: id })
}

const LEVEL: Record<string, string> = { beginner: 'iniciante', intermediate: 'intermediario', advanced: 'avancado' }
const TIME: Record<string, number> = { 'under-30': 30, '30-45': 45, '45-60': 60, 'over-60': 75 }

/** Mesmo contrato do worker `plan`, com as regras dos scripts reescritas à mão. */
export const fakePlan: PlanOf = async (job): Promise<ScriptPlan> => {
  const a = job.anamnese
  const days = Array.isArray(a.availableDays) ? a.availableDays.length : undefined
  if (job.family === 'lift') {
    const lvl = LEVEL[String(a.skillLevel)]
    if (!lvl) throw new Error(`plano lift: anamnese inválida para musculação (AnamneseSchema): skillLevel: ${String(a.skillLevel)}`)
    return { level: `${lvl}${a.injury === 'active' ? '-lesao' : ''}`, ...(days ? { freq: days } : {}), ...(a.sessionTime ? { tempo: TIME[String(a.sessionTime)] } : {}) }
  }
  if (job.family === 'strength-runners') {
    const race = typeof a.raceDate === 'string' && typeof a.startDate === 'string' ? weeksUntil(a.raceDate, a.startDate) : undefined
    const req = a.planDuration != null ? Number(a.planDuration) : undefined
    const weeks = Math.min(12, Math.max(4, race ?? req ?? 8))
    const dist = SR_DIST[weeks] ?? SR_DIST[8]
    const phases = SR_PHASES.flatMap((p, i) => Array<string>(dist[i]).fill(p.name))
    while (phases.length < weeks) phases.push(phases.at(-1)!)
    return { freq: Number(a.weeklyDays ?? days ?? 2), tempo: 60, weeks, phases: phases.slice(0, weeks), basis: race ? 'data da prova' : req != null ? 'duração do plano' : 'padrão do script', ...(req != null ? { requestedWeeks: req } : {}) }
  }
  if (a.modo === 'prova') {
    const total = typeof a.dataProva === 'string' ? weeksUntil(a.dataProva, job.today ?? '2026-10-31') : undefined
    if (!total) return { missingRaceDate: true }
    const fase = (left: number) => (left <= 1 ? 'prova' : left <= 2 ? 'taper' : left <= 3 ? 'pico' : left % 4 === 0 ? 'deload' : 'base')
    return { weeks: total, phases: Array.from({ length: total }, (_, i) => fase(total - i)), basis: 'data da prova' }
  }
  return { weeks: 6, phases: ['base', 'base', 'base', 'deload', 'especifico', 'deload'], basis: 'ciclo do modo contínuo' }
}

/** Musculação: um dia S/A/B/ISO com a prescrição da periodização da semana (ou a que `override` mandar). */
export function liftJson(rules: ProductRules, semana: number, override: Partial<Record<'S' | 'A' | 'B', { sets?: string; reps?: string; rir?: string }>> = {}) {
  const pw = rules.periodization.find((p) => p.week === semana)!
  const ex = (name: string, tier: 'S' | 'A' | 'B') => {
    const c = { ...pw.byTier[tier], ...override[tier] }
    return { name, name_br: name, sets: c.sets ?? '3', reps: c.reps ?? '10', rer: c.rir ?? '2' }
  }
  return {
    metadata: { freq: 1, tempo: 60, semana, fase: rules.phases.find((p) => p.id === pw.phaseId)!.name },
    workouts: [{ name: 'DIA A', sessionDay: 1, exercises: [ex('Leg Press 45°', 'S'), ex('Supino Vertical Máquina', 'A'), ex('Elevação Lateral DB', 'B'), { name: 'Prancha Frontal BW', sets: '3', reps: '30s', rer: '' }] }],
  }
}

/** Runner de script falso que segue a periodização (ou quebra uma célula). */
export function periodizedRunner(opts: { breakWeek?: number; rules?: (id: string) => ProductRules } = {}): Runner {
  return async (input, target) => {
    const gen = { 'nxt-lift-beginer-script': 'nxt-lift-iniciante', 'nxt-lift-intermediate-script': 'nxt-lift-intermediario', 'nxt-lift-advanced-script': 'nxt-lift-avancado' }[target.id]
    if (!gen) {
      const json = { sessions: [{ order: 1, items: [{ name: 'Agachamento', tier: 'S', sets: 3, reps: '8' }] }], phase: 'BASE' }
      return { markdown: `# ${target.id} S${input.semana}`, json, seed: input.seed, costUsd: 0 }
    }
    const rules = opts.rules?.(gen) ?? FAKE_RULES[gen]
    const json = liftJson(rules, input.semana, input.semana === opts.breakWeek ? { B: { sets: '9' } } : {})
    return { markdown: `# Semana ${input.semana} seed ${input.seed}`, json, seed: input.seed, costUsd: 0 }
  }
}
