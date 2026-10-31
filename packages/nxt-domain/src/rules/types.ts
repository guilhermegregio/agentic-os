// Modelo normalizado das regras de um gerador NXT: um `ProductRules` por gerador
// (versões com lesão são geradores próprios). As cópias (fonte única, script, skill)
// viram este mesmo formato para poderem ser comparadas célula a célula.
//
// Regra do modelo: nada é inventado. O que a cópia não declara fica ausente; o que
// existe mas não foi entendido vai para `unparsed`.

/** De onde o `ProductRules` foi lido. */
export type RulesOrigin = 'fonte-unica' | 'script' | 'skill'

/** 'S' | 'A' | 'B' (e 'ISO' em alguns) na musculação; não é fixado no tipo. */
export type Tier = string

export type InjuryStatus = 'livre' | 'adaptar' | 'bloqueado'

/** Fase como o produto a define. `deload` só é true onde a cópia a nomeia como deload. */
export type Phase = {
  id: string
  name: string
  deload: boolean
  /** Parâmetros da fase quando a cópia os declara por fase (ex.: Força p/ Corredores). */
  params?: Record<string, unknown>
}

export type PeriodCell = { sets?: string; reps?: string; rir?: string }

export type PeriodWeek = {
  week: number
  phaseId: string
  volume?: string
  byTier: Record<Tier, PeriodCell>
}

export type WeeksRule =
  /** Mesociclo de tamanho fixo (6/5/6 na musculação). */
  | { kind: 'fixed'; n: number }
  /** Ciclo variável pela data da prova ou override (Força p/ Corredores). */
  | { kind: 'range'; min: number; max: number; default: number; byRaceDate: boolean }
  /** Conforme a data da prova (Corrida). */
  | { kind: 'race' }

export type Constraints = {
  /** Ausente só quando a cópia não declara as semanas (vai junto um `unparsed`). */
  weeks?: WeeksRule
  /** Ex.: [2, 3]. Ausente = a regra não declara. */
  daysPerWeek?: number[]
  /** Minutos por sessão. Ausente = a regra não declara. */
  durations?: number[]
}

export type InjuryMark = { status: InjuryStatus; note?: string; substitute?: string }

export type RuleExercise = {
  /** Slug do nome. */
  id: string
  /** Nome exato como está na lista curada (só trim, espaço duplo e NFC). */
  name: string
  tier: Tier
  type?: string
  group?: string
  factor?: number
  complexity?: string
  equipment?: string
  pattern?: string
  obs?: string
  /** Por região de lesão (ex.: joelho, ombro). */
  injury?: Record<string, InjuryMark>
}

export type SplitDay = {
  label: string
  /** Nomes como escritos na cópia. No script o dia é um esqueleto de slots e isto fica vazio. */
  exercises: string[]
  /** Esqueleto grupo × tier do dia, quando a cópia o declara (script). */
  slots?: { group: string; tier: Tier }[]
}

export type Split = {
  id: string
  freq: number
  name: string
  archetype?: string
  days: SplitDay[]
}

export type TierRule = {
  tier: Tier
  label?: string
  role?: string
  reps?: string
  rest?: string
  cadence?: string
}

export type InjuryRule = { region: string; category: string; text: string }

/** Método de corrida como a cópia o declara; `name` sempre presente. */
export type RunningMethod = { name: string } & Record<string, unknown>

/** Template de corrida: limitante × objetivo, grade semanal por frequência. */
export type RunningTemplate = {
  limitante: string
  objetivo: string
  p1?: string
  p2?: string
  p3?: string
  /** Frequência → dias da semana (Seg..Dom), "—" = descanso. */
  grids: Record<string, string[]>
  kmRange?: Record<string, string>
}

export type Unparsed = { file: string; line?: number; text: string }

export type ProductRules = {
  generatorId: string
  /** ProductId conhecido ou o slug de um produto novo. */
  product: string
  kind: 'base' | 'lesao'
  origin: RulesOrigin
  /** "repo:arquivo#símbolo" de onde cada parte veio. */
  sources: string[]
  tiers: TierRule[]
  /** A lista curada. */
  exercises: RuleExercise[]
  splits: Split[]
  /** Definidas pelo produto; deload é opcional. */
  phases: Phase[]
  periodization: PeriodWeek[]
  constraints: Constraints
  /** Tamanho do ciclo → fase → nº de semanas, quando o produto distribui fases por ciclo. */
  phaseDistribution?: Record<string, Record<string, number>>
  injuryRules?: InjuryRule[]
  running?: { methods: RunningMethod[]; templates: RunningTemplate[] }
  unparsed: Unparsed[]
}

/** Uma cópia de regra espalhada pelos repos (checklist da T06). */
export type RuleCopy = {
  copy: 'fonte-unica' | 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'
  repo: 'app' | 'mastra' | 'agents' | 'vault-nxt'
  path: string
  symbol?: string
  covers: RuleSection[]
}

export type RuleSection = 'tiers' | 'exercises' | 'splits' | 'periodization' | 'constraints' | 'injury' | 'running'
