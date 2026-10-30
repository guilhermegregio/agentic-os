// Runs de exemplo: markdown real de nxt-training-agents/generated/ e `json` gerado pelo
// `parseTreino` real do Mastra (apps/nxt-agents/src/lib/treino-parser.ts) sobre ele.
import { hoursAgo, minutesAgo, daysAgo } from '~/mock/clock'
import type { Run, RunInput, RunJson, RunSummary } from '~/lib/types'
import advWm from './fixtures/advanced-wm-w1.json'
import advWmMd from './fixtures/advanced-wm-w1.md?raw'
import adv from './fixtures/advanced-w1.json'
import advMd from './fixtures/advanced-w1.md?raw'
import inter from './fixtures/intermediate-m-w1.json'
import interMd from './fixtures/intermediate-m-w1.md?raw'
import type { RunValidation } from './types'

const input = (over: Partial<RunInput> & { level?: string } = {}): RunInput => ({
  product: 'weight-training',
  anamnese: {
    skillLevel: over.level ?? 'advanced',
    injury: 'none',
    jointLimitation: [],
    sessionTime: 'over-60',
    weeklyDays: '4',
    availableDays: ['mon', 'tue', 'thu', 'fri'],
  },
  semana: 1,
  seed: 4242,
  includeWarmup: false,
  includeMobility: false,
  mobilityMinutes: 10,
  ...over,
})

export const runs: Run[] = [
  {
    id: 'run-0142',
    target: { kind: 'mastra', id: 'treino-from-anamnese' },
    source: { kind: 'worktree', workId: 'w-014' },
    input: input({ includeWarmup: true, includeMobility: true, mobilityMinutes: 15 }),
    markdown: advWmMd,
    json: advWm as RunJson,
    seed: 4242,
    durationMs: 48_310,
    costUsd: 0.412,
    shas: { agents: 'a17c3e0', mastra: '5d2b9f1', app: '0c4e771' },
    createdAt: minutesAgo(12),
  },
  {
    id: 'run-0139',
    target: { kind: 'script', id: 'nxt-lift-advanced-script' },
    source: { kind: 'main' },
    input: input(),
    markdown: advMd,
    json: adv as RunJson,
    seed: 4242,
    durationMs: 820,
    shas: { mastra: 'b71d0e8', app: '0c4e771' },
    createdAt: hoursAgo(2),
  },
  {
    id: 'run-0137',
    target: { kind: 'script', id: 'nxt-lift-intermediate-script' },
    source: { kind: 'main' },
    input: input({ level: 'intermediate', includeMobility: true, mobilityMinutes: 10 }),
    markdown: interMd,
    json: inter as RunJson,
    seed: 77,
    durationMs: 640,
    shas: { mastra: 'b71d0e8', app: '0c4e771' },
    createdAt: hoursAgo(5),
  },
]

const summary = (r: Run, extra: Partial<RunSummary> = {}): RunSummary => {
  const { markdown: _m, json, ...rest } = r
  return { ...rest, status: 'ok', title: `Semana ${json.metadata.semana} - ${json.metadata.fase} · ${json.metadata.variacao ?? ''}`, ...extra }
}

export const history: RunSummary[] = [
  summary(runs[0], { passRate: 0.94 }),
  summary(runs[1], { passRate: 1 }),
  summary(runs[2], { passRate: 0.89 }),
  {
    ...summary(runs[0], { id: 'run-0136', createdAt: hoursAgo(7), durationMs: 61_002, costUsd: 0.503 }),
    target: { kind: 'mastra', id: 'generate-microcycle-weight-training-free' },
    source: { kind: 'main' },
    status: 'failed',
    title: 'ZodError: anamnese.jointLimitation[0] "wrist" inválido',
  },
  { ...summary(runs[1], { id: 'run-0131', createdAt: daysAgo(1), passRate: 0.97 }), title: 'Semana 2 - Acumulação Base · PHUL Adaptado' },
]

export const validations: Record<string, RunValidation> = {
  'run-0142': {
    runId: 'run-0142',
    grader: 'skills/nxt-lift-avancado-lesao/scripts/grade_runs.py',
    passRate: 0.94,
    ranAt: minutesAgo(11),
    expectations: [
      { text: '4 sessões na semana, nos dias disponíveis (seg, ter, qui, sex)', passed: true, evidence: 'sessionDay=1,2,4,5' },
      { text: 'Cada sessão tem Warmup, Exercícios e Mobility', passed: true, evidence: '4/4 dias com as 3 seções' },
      { text: 'Mobility respeita mobilityMinutes=15 (±2 min)', passed: true, evidence: 'D1 14 min · D2 15 · D3 16 · D4 15' },
      { text: 'RIR da fase Acumulação Base = 3 em todos os exercícios principais', passed: true, evidence: '40/40 com RIR 3' },
      { text: 'Tempo estimado por sessão ≤ alvo (75 min) + 10%', passed: false, evidence: 'D2 ~85 min · D4 ~86 min (alvo 75, limite 82)' },
      { text: 'Bi-sets antagonistas com Intra 30s / Inter 90s', passed: true, evidence: '8/8 blocos' },
      { text: 'Todo exercício existe no catálogo (name_slug + video_url)', passed: true, evidence: '0 fallback genérico' },
      { text: 'json passa no WorkoutPlanSchema (zod)', passed: true, evidence: 'treino-parser ok' },
    ],
  },
  'run-0139': {
    runId: 'run-0139',
    grader: 'packages/nxt-lift-advanced-script/verify.ts',
    passRate: 1,
    ranAt: hoursAgo(2),
    expectations: [
      { text: '4 sessões na semana', passed: true, evidence: 'sessionDay=1,2,4,5' },
      { text: 'json passa no WorkoutPlanSchema (zod)', passed: true, evidence: 'ok' },
      { text: 'Determinismo: mesma seed → mesmo markdown', passed: true, evidence: 'sha256 igual em 3 execuções' },
    ],
  },
}

export const fallbackValidation = (runId: string): RunValidation => ({
  runId,
  grader: 'verify.ts',
  passRate: 0.89,
  ranAt: hoursAgo(5),
  expectations: [
    { text: 'json passa no WorkoutPlanSchema (zod)', passed: true, evidence: 'ok' },
    { text: 'Tempo estimado por sessão ≤ alvo + 10%', passed: false, evidence: 'D3 ~68 min (alvo 60, limite 66)' },
  ],
})
