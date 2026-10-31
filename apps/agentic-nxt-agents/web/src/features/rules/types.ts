// Regras de um gerador (tiers, exercícios, splits, periodização, lesões, métodos) e onde
// cada regra está copiada: planilha, skill, script, lesão, vídeo, validador, n8n. Cada
// cópia tem um selo (✓ igual / ✕ diferente / — ausente) contra a fonte de verdade.
import type { SealValue } from '~/components/ui'
import type { ProductId, RepoKey } from '~/lib/types'

/** Lugares onde uma regra pode estar copiada. */
export type RuleSource = 'planilha' | 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'

export const RULE_SOURCES: { id: RuleSource; label: string; hint: string }[] = [
  { id: 'planilha', label: 'Planilha', hint: 'xlsx do coach (versão ativa)' },
  { id: 'skill', label: 'Skill', hint: 'references/*.md' },
  { id: 'script', label: 'Script', hint: 'src/data/*.ts' },
  { id: 'lesao', label: 'Lesão', hint: 'versão com lesão' },
  { id: 'video', label: 'Vídeo', hint: 'catálogo do app' },
  { id: 'validador', label: 'Validador', hint: 'grade_runs / verify' },
  { id: 'n8n', label: 'n8n', hint: 'workflow que chama' },
]

export type Seals = Partial<Record<RuleSource, SealValue>>

export type Tier = 'S' | 'A' | 'B'
export type ExerciseType = 'FIXO' | 'LIVRE' | 'BW' | 'ISO'
export type InjuryRegion = 'joelho' | 'ombro' | 'lombar' | 'quadril'
export type InjuryStatus = 'livre' | 'adaptar' | 'bloqueado'

export const REGIONS: { id: InjuryRegion; label: string; icon: string }[] = [
  { id: 'joelho', label: 'Joelho/Tornozelo', icon: '🦵' },
  { id: 'ombro', label: 'Ombro/Cotovelo/Punho', icon: '💪' },
  { id: 'lombar', label: 'Lombar/Coluna', icon: '🔵' },
  { id: 'quadril', label: 'Quadril/Coxa', icon: '🍑' },
]

export type InjuryCell = { status: InjuryStatus; note?: string }

export type TierRule = { tier: Tier; label: string; role: string; reps: string; rest: string; cadence: string; seals: Seals }

export type RuleExercise = {
  name: string
  tier: Tier
  type: ExerciseType
  group: string
  factor: number
  complexity: 'Básica' | 'Moderada' | 'Avançada'
  pattern?: string
  obs?: string
  /** Status por região (só nas versões com lesão). */
  injuries?: Partial<Record<InjuryRegion, InjuryCell>>
  /** Vídeo no catálogo do app; `null` = o card vai sem vídeo. */
  video: string | null
  seals: Seals
}

export type SplitDay = { label: string; exercises: string[] }
export type SplitVariation = {
  id: string
  freq: number
  n: number
  name: string
  archetype: string
  minutes: string
  days: SplitDay[]
  /** Nomes usados no split que não estão na tier-list (o script resolve por sinônimo). */
  unknown: string[]
  seals: Seals
}

export type PeriodWeek = {
  week: number
  phase: string
  deload?: boolean
  volume: string
  rir: Record<Tier, string>
  reps: Record<Tier, string>
  sets: Record<Tier, string>
  seals: Seals
  /** Células em que alguma cópia diverge (ex.: `sets.B` → "script: 4"). */
  cellDiffs?: { cell: `${'rir' | 'reps' | 'sets'}.${Tier}`; text: string }[]
}

export type InjuryRule = { region: InjuryRegion; category: string; text: string; seals: Seals }

export type RunLimitante = 'vo2' | 'lt2' | 'economia' | 'muscular'
export const LIMITANTES: { id: RunLimitante; label: string }[] = [
  { id: 'vo2', label: 'VO2max' },
  { id: 'lt2', label: 'Limiar (LT2)' },
  { id: 'economia', label: 'Economia' },
  { id: 'muscular', label: 'Muscular' },
]
export type Priority = 'P1' | 'P2' | 'P3' | '—'
export type RunMethod = { name: string; zone: string; format: string; priority: Record<RunLimitante, Priority>; seals: Seals }
export type RunTemplate = { limitante: RunLimitante; objetivo: string; weeks: string; sessions: string; quality: string; seals: Seals }

export type GeneratorRef = { id: string; label: string; kind: 'base' | 'lesao'; weeks: number | 'race' }

export type GeneratorRules = GeneratorRef & {
  product: ProductId
  /** Selos que fazem sentido neste gerador (colunas da tabela). */
  sources: RuleSource[]
  tiers: TierRule[]
  exercises: RuleExercise[]
  splits: SplitVariation[]
  periodization: PeriodWeek[]
  injuries?: InjuryRule[]
  methods?: RunMethod[]
  templates?: RunTemplate[]
}

export type ProductRules = { product: ProductId; generators: GeneratorRef[]; rules: GeneratorRules }

// --- Mudança nas regras (change-set) -------------------------------------------

export type RuleChange =
  | { kind: 'add'; exercise: string; tier: Tier; group: string; video: string | null }
  | { kind: 'remove'; exercise: string }
  | { kind: 'tier'; exercise: string; from: Tier; to: Tier }
  | { kind: 'period'; week: number; field: 'rir' | 'reps' | 'sets'; tier: Tier; from: string; to: string }

export type TouchedFile = { repo: RepoKey | 'vault'; path: string; what: string }

export type ChangeSetPreview = { summary: string[]; files: TouchedFile[]; warnings: string[] }

/** Exercício do catálogo do app (o que tem nome canônico e, talvez, vídeo). */
export type CatalogExercise = { name: string; slug: string; group: string; video: string | null }

// --- Planilhas ------------------------------------------------------------------

export type SheetTabKind = 'tiers' | 'parametros' | 'split' | 'periodizacao' | 'anamnese' | 'lesoes' | 'metodos' | 'visao' | null

export type SheetTab = { name: string; kind: SheetTabKind; rows: string[][] }

export type SheetSummary = { id: string; file: string; version: string; active: boolean; uploadedAt: string; uploadedBy: string; tabs: number; note?: string }

export type Sheet = SheetSummary & { tabsData: SheetTab[] }

export type SheetDiff = {
  id: string
  area: 'Tiers' | 'Exercícios' | 'Splits' | 'Periodização' | 'Lesões' | 'Métodos'
  item: string
  sheet: string
  implemented: string
  /** Onde o implementado diverge da planilha. */
  where: RuleSource[]
  accepted?: { reason: string; by: string; at: string }
}

export type SheetsReport = { product: ProductId; sheets: SheetSummary[]; diffs: SheetDiff[] }

/** Resultado de subir um xlsx novo para um produto existente. */
export type UploadAnalysis = {
  file: string
  generator: string
  /** O que mudou contra a planilha ativa. */
  vsSheet: { area: SheetDiff['area']; item: string; before: string; after: string }[]
  /** Como fica contra o implementado (skill, script…). */
  vsImplemented: SheetDiff[]
  files: TouchedFile[]
}

/** Resultado de ler um xlsx para criar um produto novo. */
export type Recognition = {
  file: string
  tabs: { name: string; kind: SheetTabKind; summary: string }[]
  tiers: string[]
  exercises: number
  splits: { freq: number; variations: number }[]
  periodization: { weeks: number; deload: number | null }
  questions: { title: string; options: string[] }[]
  unrecognized: string[]
  suggested: { name: string; slug: string; modality: string; family: string }
}

export type NewProductPlan = { workId: string; kind: 'novo-produto'; repos: { repo: RepoKey; what: string }[]; steps: string[]; files: TouchedFile[] }
