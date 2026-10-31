// Regras de um gerador (tiers, exercícios curados, splits, fases e periodização,
// restrições, lesões; na corrida, métodos e templates) e onde cada regra está copiada:
// skill, script, lesão, vídeo, validador, n8n. Cada cópia tem um selo (✓ igual /
// ✕ diferente / — ausente) contra a fonte única do gerador (ou contra o script, enquanto
// o gerador não tem fonte única).
//
// Espelha `server/rules/types.ts` e o modelo do `@agentic-os/nxt-domain` (mudou lá, muda aqui).
import type { RepoKey, WeeksRule } from '~/lib/types'

/** Lugares onde uma regra está copiada. */
export type CopyId = 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'

export const COPIES: { id: CopyId; label: string; short: string; hint: string }[] = [
  { id: 'skill', label: 'Skill', short: 'skill', hint: 'references/*.md' },
  { id: 'script', label: 'Script', short: 'script', hint: 'src/data/*.ts' },
  { id: 'lesao', label: 'Lesão', short: 'lesão', hint: 'versão com lesão' },
  { id: 'video', label: 'Vídeo', short: 'vídeo', hint: 'catálogo do app' },
  { id: 'validador', label: 'Validador', short: 'validador', hint: 'grade_runs / verify' },
  { id: 'n8n', label: 'n8n', short: 'n8n', hint: 'workflow que chama' },
]

/** `ref` = "repo:arquivo#símbolo" da cópia. */
export type Seal = { state: 'ok' | 'diff' | 'missing'; text?: string; ref?: string }
/** Chave ausente = a cópia não se aplica à regra (a tela mostra —). */
export type Seals = Partial<Record<CopyId, Seal>>

export type RulesOrigin = 'fonte-unica' | 'script'
export type GeneratorKind = 'base' | 'lesao'

/** 'S' | 'A' | 'B' (e 'ISO', 'P'…); não é fixado no tipo. */
export type Tier = string
export type InjuryStatus = 'livre' | 'adaptar' | 'bloqueado'

export type GeneratorRef = {
  id: string
  label: string
  kind: GeneratorKind
  origin: RulesOrigin
  /** `null` = a referência não declara as semanas. */
  weeks: WeeksRule | null
}

/** Fase como o produto a define. `deload` só é true onde a cópia a nomeia como deload. */
export type Phase = { id: string; name: string; deload: boolean; params?: Record<string, unknown> }

export type PeriodCell = { sets?: string; reps?: string; rir?: string }

export type Constraints = { weeks?: WeeksRule; daysPerWeek?: number[]; durations?: number[] }

export type InjuryMark = { status: InjuryStatus; note?: string; substitute?: string }

/** Regra que só existe numa cópia (ex.: exercício na skill e fora do script). */
type Extra = { extraIn?: CopyId[] }

export type TierRule = { tier: Tier; label?: string; role?: string; reps?: string; rest?: string; cadence?: string; seals: Seals }

export type RuleExercise = {
  id: string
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
  /** Vídeo no catálogo do app; `null` = o card vai sem vídeo. */
  video: string | null
  seals: Seals
} & Extra

export type SplitDay = { label: string; exercises: string[]; slots?: { group: string; tier: Tier }[] }

export type Split = {
  id: string
  freq: number
  name: string
  archetype?: string
  days: SplitDay[]
  /** Nomes usados no split que não estão na lista curada (divergência, nunca sinônimo). */
  outsideCurated: string[]
  seals: Seals
}

export type PeriodWeek = {
  week: number
  phaseId: string
  volume?: string
  byTier: Record<Tier, PeriodCell>
  deload: boolean
  seals: Seals
  /** Células em que alguma cópia diverge: `cell` = "<tier>.<campo>" (ex.: "B.sets"), `text` = "script: 4". */
  cellDiffs: { cell: string; text: string }[]
}

export type InjuryRule = { region: string; category: string; text: string; seals: Seals } & Extra

/** Método de corrida como a cópia o declara; `name` sempre presente. */
export type RunningMethod = { name: string; seals: Seals } & Record<string, unknown>

/** Template de corrida: limitante × objetivo, grade semanal por frequência. */
export type RunningTemplate = {
  limitante: string
  objetivo: string
  p1?: string
  p2?: string
  p3?: string
  grids: Record<string, string[]>
  kmRange?: Record<string, string>
  seals: Seals
}

export type GeneratorRules = {
  id: string
  label: string
  kind: GeneratorKind
  origin: RulesOrigin
  /** Aviso da origem; sem fonte única: "ainda sem fonte única: mostrando o script, que é o que gera o treino". */
  notice: string
  /** `rules.json` existe mas não passa na validação. */
  sourceErrors?: string[]
  /** Cópias que existem para este gerador (colunas dos selos). */
  copies: CopyId[]
  /** "Regras com cópia divergente". */
  divergent: number
  counts: Partial<Record<CopyId, { ok: number; diff: number; missing: number }>>
  tiers: TierRule[]
  exercises: RuleExercise[]
  splits: Split[]
  phases: Phase[]
  periodization: PeriodWeek[]
  constraints: Constraints & { seals: Seals }
  injuryRules?: InjuryRule[]
  running?: { methods: RunningMethod[]; templates: RunningTemplate[] }
  /** Todo nome fora da lista curada e onde apareceu. */
  outsideCurated: { name: string; where: string }[]
}

export type RulesView = {
  product: string
  /** `main` (o que está no ar) ou o id do trabalho cujos worktrees foram lidos. */
  root: 'main' | string
  generators: GeneratorRef[]
  generator: GeneratorRules
}

/** Exercício do catálogo do app (`GET /api/catalog/exercises`). */
export type CatalogExercise = { name: string; slug: string; group?: string; video: string | null }

// --- Mudança nas regras (change-set; espelha `server/rules/types.ts`) -----------------

/** `from` é conferido/normalizado pelo servidor contra a main. */
export type RuleChange =
  | { kind: 'add'; exercise: string; tier: Tier; group?: string; video: string | null }
  | { kind: 'remove'; exercise: string }
  | { kind: 'tier'; exercise: string; from: Tier; to: Tier }
  | { kind: 'period'; week: number; field: 'rir' | 'reps' | 'sets'; tier: Tier; from: string; to: string }

export type TouchedFile = { repo: RepoKey | 'vault'; path: string; what: string }

/** Repo de uma cópia (o validador mora no vault-nxt, fora dos worktrees). */
export type CopyRepo = RepoKey | 'vault-nxt'

export type ChangeSetPreview = {
  /** Um item por mudança (mesma ordem), com antes → depois. */
  summary: string[]
  files: { repo: CopyRepo; path: string; what: string }[]
  /** Ex.: "o ciclo do intermediário tem 5 semanas", "o nome não está na lista". */
  rejected: { index: number; reason: string }[]
  /** Ex.: "sem vídeo no card". */
  warnings: string[]
  /** Selo "ainda não está no ar". */
  live: false
}

// --- Produto novo (prompt e/ou anexos) ---------------------------------------------

/** Lacuna das regras propostas: a tela mostra — e a pergunta; nunca preenchida por suposição. */
export type RulesGap = { field: string; question: string }

/** Regras propostas de um produto novo: o `ProductRules` com tudo opcional. */
export type ProductRulesDraft = {
  tiers?: { tier: string; label?: string; role?: string; reps?: string; rest?: string; cadence?: string }[]
  exercises?: { id?: string; name: string; tier: string; group?: string; equipment?: string; type?: string }[]
  splits?: { id?: string; freq: number; name: string; days: { label: string; exercises: string[] }[] }[]
  phases?: { id: string; name: string; deload: boolean }[]
  periodization?: { week: number; phaseId: string; volume?: string; byTier: Record<string, { sets?: string; reps?: string; rir?: string }> }[]
  constraints?: { weeks?: WeeksRule; daysPerWeek?: number[]; durations?: number[] }
  injuryRules?: { region: string; category: string; text: string }[]
}

export const BASE_FAMILIES = [
  { id: 'nxt-lift', label: 'nxt-lift (tiers + periodização)' },
  { id: 'nxt-strength-runners', label: 'nxt-strength-runners (força p/ corrida)' },
  { id: 'nxt-run', label: 'nxt-run (métodos + data da prova)' },
  { id: 'nenhuma', label: 'nenhuma — começar do zero' },
] as const
export type BaseFamily = (typeof BASE_FAMILIES)[number]['id']

/** `GET /api/products/drafts/:id`: o rascunho (ainda não é trabalho). */
export type DraftView = {
  id: string
  /** `reading`: o assistente está lendo; `proposed`: regras para revisar; `revising`: você pediu correções. */
  state: 'reading' | 'proposed' | 'revising' | 'accepted'
  text: string
  name?: string
  slug?: string
  modality?: string
  baseFamily?: BaseFamily
  attachments: { n: number; name: string; size: number; kind: 'xlsx' | 'csv' | 'pdf' | 'image' | 'text'; warnings: string[] }[]
  recognized: { name: string; recognized: string[]; unrecognized: string[] }[]
  rules?: ProductRulesDraft
  gaps: RulesGap[]
  messages: { id: string; role: 'user' | 'operator' | 'tool' | 'guard'; text: string; at: string }[]
  session: 'streaming' | 'idle' | 'waiting'
  workId?: string
}
