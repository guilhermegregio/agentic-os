// Shapes compartilhados entre features. Espelham os shapes reais do server/nxt-domain
// (plano agentic-nxt-agents): trocar mock por API real não muda estes tipos.

export type RepoKey = 'app' | 'mastra' | 'agents'

export const REPOS: Record<RepoKey, { label: string; path: string }> = {
  app: { label: 'nxt-app-workout', path: '~/code/nxt-app-workout' },
  mastra: { label: 'nxtapp-vps', path: '~/code/nxtapp-vps' },
  agents: { label: 'nxt-training-agents', path: '~/code/nxt-training-agents' },
}

export type RunTarget = { kind: 'script' | 'mastra'; id: string }
export type RunSource = { kind: 'main' | 'worktree'; workId?: string }

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced'
export type Injury = 'none' | 'healed' | 'active'
export type JointLimitation = 'knee' | 'ankle' | 'shoulder' | 'hip' | 'spine' | 'other'
export type SessionTime = 'under-30' | '30-45' | '45-60' | 'over-60'
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export type WeightTrainingAnamnese = {
  skillLevel: SkillLevel
  injury: Injury
  jointLimitation: JointLimitation[]
  sessionTime: SessionTime
  weeklyDays: number
  availableDays: Weekday[]
}

/** Respostas cruas da anamnese (`anamneses.answers`); o shape muda por produto. */
export type AnamneseAnswers = Record<string, string | string[]>

export type RunInput = {
  product: ProductId
  anamnese: AnamneseAnswers
  semana: number
  seed: number
  includeWarmup: boolean
  includeMobility: boolean
  mobilityMinutes: 5 | 10 | 15
  /** Início da S1 (AAAA-MM-DD) quando o ciclo é medido pela data da prova. */
  today?: string
}

// --- Semanas do ciclo e custo (regras do gerador × Lab) ---------------------------

/** Semanas do ciclo como a regra do gerador declara (`nxt-domain` `WeeksRule`). */
export type WeeksRule =
  | { kind: 'fixed'; n: number }
  | { kind: 'range'; min: number; max: number; default: number; byRaceDate: boolean }
  | { kind: 'race' }

/** Semanas de um alvo do Lab: N fixo, `race` (pela data da prova) ou faixa (padrão sem prova). */
export type WeeksSpec = number | 'race' | { min: number; max: number; default: number }

/** Custo por semana gerada: zero no script; faixa dos runs reais no Mastra; `none` sem histórico. */
export type TargetCost = { kind: 'zero' } | { kind: 'history'; min: number; median: number; max: number; runs: number } | { kind: 'none' }

/** O que a regra do gerador aceita; campo ausente = a regra não declara. */
export type TargetConstraints = { daysPerWeek?: number[]; durations?: number[] }

/** Exercício como sai do `treino-parser.ts` do Mastra (`workout-plan-schema.ts`). */
export type PlanExercise = {
  id: string
  name: string
  name_br: string
  name_en: string
  name_slug: string
  sets: string
  reps: string
  rest: string
  pse: string
  rer: string
  type: 'tradicional' | 'superset'
  order: number
  blockId?: string
  instructions: string
  video_url?: string
}

export type PlanWorkout = { name: string; sessionDay: number; exercises: PlanExercise[] }

/** `json` do run: `WorkoutPlan` do Mastra, que vira `microcycle.parsed_data` (`ParsedWorkout`-like). */
export type RunJson = {
  metadata: { freq: number; tempo: number; semana: number; fase: string; variacao?: string; arquetipo?: string }
  warmup?: PlanWorkout[]
  workouts: PlanWorkout[]
  mobility?: PlanWorkout[]
}

export type Run = {
  id: string
  target: RunTarget
  source: RunSource
  input: RunInput
  markdown: string
  json: RunJson
  seed: number
  durationMs: number
  costUsd?: number
  shas: { agents?: string; mastra?: string; app?: string }
  createdAt: string
}

export type RunSummary = Omit<Run, 'markdown' | 'json'> & {
  status: 'ok' | 'failed' | 'running'
  passRate?: number
  title: string
}

// ---------------------------------------------------------------------------
// Produtos (modalidades). Cada um tem anamnese, gerador e fluxo próprios.

export type ProductId = 'weight-training' | 'strength-runners' | 'running'

export const PRODUCTS: Record<ProductId, { name: string; short: string; icon: string; appSlug: string }> = {
  'weight-training': { name: 'Musculação', short: 'Musculação', icon: '🏋', appSlug: 'weight-training' },
  'strength-runners': { name: 'Força para Corredores', short: 'Força p/ Corredores', icon: '🦵', appSlug: 'strength-runners' },
  running: { name: 'Corrida', short: 'Corrida', icon: '🏃', appSlug: 'running' },
}

/** "No ar" = o que está na main dos repos; trabalho = worktree em andamento. */
export type Version = 'main' | `w-${string}`
