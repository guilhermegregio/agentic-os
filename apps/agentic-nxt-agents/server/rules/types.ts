// Shapes que a API de Regras devolve: espelhados em `web/src/features/rules/types.ts`
// (mudou aqui, muda lá). Só leitura — as rotas de escrita (mudar/consolidar regras) são
// de outra feature e sempre abrem trabalho.
import type {
  Constraints,
  InjuryRule,
  PeriodWeek,
  Phase,
  ProductId,
  RuleExercise,
  RunningMethod,
  RunningTemplate,
  Split,
  TierRule,
  WeeksRule,
} from '@agentic-os/nxt-domain'

export type CopyId = 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'
/** `ref` = "repo:arquivo#símbolo" da cópia. */
export type Seal = { state: 'ok' | 'diff' | 'missing'; text?: string; ref?: string }
/** Chave ausente = a cópia não se aplica à regra (a tela mostra —). */
export type Seals = Partial<Record<CopyId, Seal>>

export type RulesOrigin = 'fonte-unica' | 'script'
export type GeneratorKind = 'base' | 'lesao'

export type GeneratorRef = {
  id: string
  label: string
  kind: GeneratorKind
  origin: RulesOrigin
  /** `null` = a referência não declara as semanas. */
  weeks: WeeksRule | null
}

/** Regra que só existe numa cópia (ex.: exercício na skill e fora do script). */
type Extra = { extraIn?: CopyId[] }

export type GeneratorRules = {
  id: string
  label: string
  kind: GeneratorKind
  origin: RulesOrigin
  /** Aviso da origem; sem fonte única: "ainda sem fonte única: mostrando o script, que é o que gera o treino". */
  notice: string
  /** `rules.json` existe mas não passa no zod. */
  sourceErrors?: string[]
  /** Cópias que existem para este gerador. */
  copies: CopyId[]
  /** "Regras com cópia divergente". */
  divergent: number
  /** Por cópia: quantas regras iguais, divergentes e ausentes. */
  counts: Partial<Record<CopyId, { ok: number; diff: number; missing: number }>>
  tiers: (TierRule & { seals: Seals })[]
  exercises: (RuleExercise & { video: string | null; seals: Seals } & Extra)[]
  splits: (Split & { outsideCurated: string[]; seals: Seals })[]
  phases: Phase[]
  periodization: (PeriodWeek & { deload: boolean; seals: Seals; cellDiffs: { cell: string; text: string }[] })[]
  constraints: Constraints & { seals: Seals }
  injuryRules?: (InjuryRule & { seals: Seals } & Extra)[]
  /** Corrida: métodos (zona, prioridade por limitante) e templates (limitante × objetivo). */
  running?: { methods: (RunningMethod & { seals: Seals })[]; templates: (RunningTemplate & { seals: Seals })[] }
  /** Todo nome fora da lista curada e onde apareceu. */
  outsideCurated: { name: string; where: string }[]
}

export type RulesView = {
  product: ProductId
  /** `main` (o que está no ar) ou o id do trabalho cujos worktrees foram lidos. */
  root: 'main' | string
  generators: GeneratorRef[]
  generator: GeneratorRules
}

export type CatalogExercise = { name: string; slug: string; group?: string; video: string | null }
