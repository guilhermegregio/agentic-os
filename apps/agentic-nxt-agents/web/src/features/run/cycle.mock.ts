// Ciclo de exemplo: iniciante 3×/sem, Variação 1 (Full Body A/B/C — Padrão-Ouro) dos
// splits-3x.md, gerado com os números REAIS do script (nxt-lift-beginer-script/src/data/
// periodization.ts) e conferido contra a periodização REAL da skill (periodizacao.md).
// O trabalho w-021 é o mesmo ciclo com o script corrigido para seguir a skill.
import { catalogMock, rulesMock } from '~/features/rules/mock'
import tiersIniciante from '~/features/rules/fixtures/tiers-iniciante.json'
import videoCatalog from '~/features/rules/fixtures/video-catalog.json'
import type { PeriodWeek, Tier } from '~/features/rules/types'
import { hoursAgo } from '~/mock/clock'
import type { PlanExercise, PlanWorkout, RunJson } from '~/lib/types'
import type { Cycle, CycleCheck, CycleCompareRow, CycleMismatch, CycleWeek } from './types'

type Slot = { name: string; tier: Tier | 'ISO'; block?: string }

const DAYS: { sessionDay: number; name: string; slots: Slot[] }[] = [
  {
    sessionDay: 1,
    name: 'DIA A - Segunda - Quad dominante',
    slots: [
      { name: 'Leg Press 45°', tier: 'S' },
      { name: 'Supino Vertical Máquina', tier: 'A', block: 'block01' },
      { name: 'Remada Haltere Apoiado', tier: 'A', block: 'block01' },
      { name: 'Cadeira Flexora', tier: 'A', block: 'block02' },
      { name: 'RDL com Halteres', tier: 'A', block: 'block02' },
      { name: 'Elevação Lateral DB', tier: 'B' },
    ],
  },
  {
    sessionDay: 3,
    name: 'DIA B - Quarta - Isquio dominante',
    slots: [
      { name: 'Puxada Alta Pronada', tier: 'S' },
      { name: 'Leg Press 45°', tier: 'A', block: 'block03' },
      { name: 'Agachamento Goblet DB', tier: 'A', block: 'block03' },
      { name: 'Desenvolvimento Máquina', tier: 'A', block: 'block04' },
      { name: 'Elevação Lateral DB', tier: 'B', block: 'block04' },
      { name: 'Tríceps Pulley Corda', tier: 'B' },
    ],
  },
  {
    sessionDay: 5,
    name: 'DIA C - Sexta - Peito/Costas dominante',
    slots: [
      { name: 'Supino Vertical Máquina', tier: 'A', block: 'block05' },
      { name: 'Remada Haltere Apoiado', tier: 'A', block: 'block05' },
      { name: 'Cadeira Extensora', tier: 'B', block: 'block06' },
      { name: 'Agachamento BW', tier: 'B', block: 'block06' },
      { name: 'Rosca Direta DB', tier: 'B' },
      { name: 'Prancha Frontal BW', tier: 'ISO' },
    ],
  },
]

type Params = { rir: Record<number, Record<Tier, number>>; reps: Record<number, Record<Tier, number>>; sets: Record<number, Record<Tier, number>> }
const all = (n: number) => ({ S: n, A: n, B: n })

/** Números do script (periodization.ts): RIR único por semana. */
const SCRIPT: Params = {
  rir: { 1: all(3), 2: all(3), 3: all(2), 4: all(2), 5: all(2), 6: all(3) },
  reps: { 1: { S: 8, A: 10, B: 12 }, 2: { S: 8, A: 10, B: 12 }, 3: { S: 9, A: 11, B: 13 }, 4: { S: 10, A: 11, B: 14 }, 5: { S: 10, A: 12, B: 15 }, 6: { S: 7, A: 8, B: 11 } },
  sets: { 1: all(3), 2: { S: 4, A: 4, B: 3 }, 3: { S: 4, A: 4, B: 3 }, 4: { S: 4, A: 5, B: 4 }, 5: { S: 4, A: 4, B: 3 }, 6: { S: 4, A: 4, B: 3 } },
}

/** Trabalho w-021: script segue a skill (S na borda conservadora; séries da tabela). */
const WORK: Params = {
  ...SCRIPT,
  rir: { ...SCRIPT.rir, 3: { S: 3, A: 2, B: 2 }, 4: { S: 3, A: 2, B: 2 } },
  sets: { ...SCRIPT.sets, 4: { S: 4, A: 5, B: 5 }, 5: all(4), 6: all(4) },
}

const info = new Map((tiersIniciante as { name: string; pattern: string; obs: string }[]).map((t) => [t.name, t]))
const cat = new Map(catalogMock.map((c) => [c.name, c]))
const en = new Map(videoCatalog.map((v) => [v.name, v.name_en]))
const REST: Record<Tier, string> = { S: '120s', A: '90s', B: '60s' }

function weekJson(p: Params, semana: number, fase: string): RunJson {
  const workouts: PlanWorkout[] = DAYS.map((d) => {
    let order = 0
    const exercises: PlanExercise[] = d.slots.map((s, i) => {
      const first = !s.block || d.slots[i - 1]?.block !== s.block
      if (first) order++
      const t: Tier = s.tier === 'ISO' ? 'A' : s.tier
      const c = cat.get(s.name)
      const meta = info.get(s.name)
      return {
        id: `ex-${d.sessionDay}-${i + 1}`,
        name: s.name,
        name_br: s.name,
        name_en: en.get(s.name) ?? '',
        name_slug: c?.slug ?? s.name.toLowerCase(),
        sets: String(s.tier === 'ISO' ? 3 : p.sets[semana][t]),
        reps: s.tier === 'ISO' ? `${25 + semana * 5}s` : String(p.reps[semana][t]),
        rest: s.block ? (first ? (s.tier === 'B' ? '15s' : '30s') : REST[t]) : s.tier === 'ISO' ? '60s' : REST[t],
        pse: '',
        rer: s.tier === 'ISO' ? '' : String(p.rir[semana][t]),
        type: s.block ? 'superset' : 'tradicional',
        order,
        ...(s.block ? { blockId: s.block } : {}),
        instructions: [s.tier === 'B' ? 'Cadência 2-0-1-0' : s.tier === 'ISO' ? 'Isométrico · +5s/sem' : 'Cadência 3-0-1-0', meta?.obs, meta?.pattern && `Padrão: ${meta.pattern}`].filter(Boolean).join(' | '),
        ...(c?.video ? { video_url: c.video } : {}),
      }
    })
    return { name: d.name, sessionDay: d.sessionDay, exercises }
  })
  return { metadata: { freq: 3, tempo: 60, semana, fase, variacao: 'Full Body A/B/C — Padrão-Ouro', arquetipo: 'padrao-ouro' }, workouts }
}

// --- conferência contra a periodização da skill ------------------------------------

const inRange = (got: string, want: string) => {
  if (want === '—') return true
  const [a, b] = want.split('–').map(Number)
  const g = Number(got)
  return b ? g >= a && g <= b : g === a
}

function mismatches(weeks: CycleWeek[], period: PeriodWeek[]): CycleMismatch[] {
  const out: CycleMismatch[] = []
  const seen = new Set<string>()
  for (const w of weeks) {
    const p = period.find((x) => x.week === w.semana)
    if (!p) continue
    for (const d of DAYS)
      d.slots.forEach((s, i) => {
        if (s.tier === 'ISO') return
        const ex = w.json!.workouts.find((x) => x.sessionDay === d.sessionDay)?.exercises[i]
        if (!ex) return
        for (const [field, key] of [['sets', 'sets'], ['reps', 'reps'], ['rer', 'rir']] as const) {
          const want = p.byTier[s.tier]?.[key] ?? '—'
          const k = `${w.semana}|${s.name}|${field}`
          if (!inRange(ex[field], want) && !seen.has(k)) {
            seen.add(k)
            out.push({ semana: w.semana, exercise: s.name, field: key, got: ex[field], want })
          }
        }
      })
  }
  return out
}

const rules = rulesMock('weight-training', 'nxt-lift-iniciante').generator
const period = rules.periodization
const phaseName = (id: string) => rules.phases.find((x) => x.id === id)?.name ?? id

const buildWeeks = (p: Params, prefix: string, rate: (bad: number) => number): CycleWeek[] =>
  period.map((pw) => {
    const json = weekJson(p, pw.week, phaseName(pw.phaseId))
    const w: CycleWeek = { semana: pw.week, phaseId: pw.phaseId, fase: phaseName(pw.phaseId), deload: pw.deload, runId: `${prefix}-s${pw.week}`, status: 'ok', passRate: 1, json }
    w.passRate = rate(mismatches([w], period).length)
    return w
  })

const mainWeeks = buildWeeks(SCRIPT, 'run-0150', (bad) => (bad ? Math.max(0.71, 1 - bad * 0.04) : 1))
const workWeeks = buildWeeks(WORK, 'run-0160', (bad) => (bad ? Math.max(0.71, 1 - bad * 0.04) : 1))
const mainMis = mismatches(mainWeeks, period)

const volume = (w: CycleWeek) => w.json!.workouts.flatMap((d) => d.exercises).reduce((n, e) => n + (Number(e.sets) || 0) * (Number(e.reps) || 0), 0)
const fieldLabel = { sets: 'séries', reps: 'reps', rir: 'RIR', rer: 'RIR' } as const
const weeksOf = (f: CycleMismatch['field']) => [...new Set(mainMis.filter((m) => m.field === f).map((m) => m.semana))]
const describe = (f: CycleMismatch['field']) =>
  [...new Set(mainMis.filter((m) => m.field === f).map((m) => `S${m.semana}: ${fieldLabel[f]} ${m.got} (pede ${m.want})`))].slice(0, 4).join(' · ')

const v5 = volume(mainWeeks[4])
const v6 = volume(mainWeeks[5])

const checks: CycleCheck[] = [
  { text: 'RIR de cada semana confere com a periodização', passed: !weeksOf('rir').length, evidence: weeksOf('rir').length ? `${describe('rir')} — tier S` : '6/6 semanas', weeks: weeksOf('rir') },
  { text: 'Reps de cada semana conferem com a periodização (piso → teto)', passed: !weeksOf('reps').length, evidence: weeksOf('reps').length ? describe('reps') : 'S1–S2 no piso · S5 no teto · S6 −20%', weeks: weeksOf('reps') },
  { text: 'Séries de cada semana conferem com a periodização', passed: !weeksOf('sets').length, evidence: weeksOf('sets').length ? `${describe('sets')} — tier B` : '6/6 semanas', weeks: weeksOf('sets') },
  { text: 'Deload (S6) reduz o volume', passed: v6 < v5, evidence: `séries × reps: S5 ${v5} → S6 ${v6} (${Math.round((v6 / v5 - 1) * 100)}%) · a skill fala em 50%`, weeks: [6] },
  { text: 'Mesmos exercícios em todas as semanas (mesma seed)', passed: true, evidence: '18 exercícios iguais de S1 a S6' },
  { text: 'Todo exercício existe no catálogo e tem vídeo', passed: true, evidence: '0 fallback genérico' },
  { text: 'json de todas as semanas passa no formato dos cards', passed: true, evidence: 'WorkoutPlanSchema ok em 6/6' },
]

function compareRows(): CycleCompareRow[] {
  return mainWeeks.map((m, i) => {
    const w = workWeeks[i]
    const changes = new Set<string>()
    m.json!.workouts.forEach((d, di) =>
      d.exercises.forEach((e, ei) => {
        const o = w.json!.workouts[di].exercises[ei]
        const slot = DAYS[di].slots[ei]
        for (const f of ['sets', 'reps', 'rer'] as const) if (e[f] !== o[f]) changes.add(`tier ${slot.tier}: ${fieldLabel[f]} ${e[f]} → ${o[f]}`)
      }),
    )
    const verdict: CycleCompareRow['verdict'] = (w.passRate ?? 0) > (m.passRate ?? 0) ? 'melhorou' : (w.passRate ?? 0) < (m.passRate ?? 0) ? 'piorou' : 'igual'
    return { semana: m.semana, main: { runId: m.runId, score: m.passRate }, work: { runId: w.runId, score: w.passRate }, verdict, changes: [...changes] }
  })
}

export const cycles: Cycle[] = [
  {
    id: 'cyc-0007',
    title: 'Iniciante · 3×/sem · 60 min · sem lesão',
    product: 'weight-training',
    generator: 'nxt-lift-iniciante',
    target: { kind: 'script', id: 'nxt-lift-beginer-script' },
    source: { kind: 'main' },
    seed: 4242,
    anamnese: { skillLevel: 'beginner', injury: 'none', jointLimitation: [], sessionTime: '45-60', weeklyDays: '3', availableDays: ['mon', 'wed', 'fri'] },
    weeks: mainWeeks,
    checks,
    mismatches: mainMis,
    slotTiers: Object.fromEntries(DAYS.flatMap((d) => d.slots.map((x, i) => [`${d.sessionDay}-${i}`, x.tier]))),
    durationMs: 6 * 760,
    createdAt: hoursAgo(1),
    compare: { workId: 'w-021', title: 'periodização do script igual à skill', weeks: workWeeks, rows: compareRows() },
  },
]

export const cycleMock = (id: string) => cycles.find((c) => c.id === id) ?? cycles[0]
