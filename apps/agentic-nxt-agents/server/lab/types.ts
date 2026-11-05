// Shapes do Lab. Espelham `web/src/lib/types.ts` (Run, RunSummary, RunInput) e
// `web/src/features/lab/types.ts` (catálogo e pedido de geração): mudou aqui, muda lá.
import type { ProductId, RepoKey, Roots } from '@agentic-os/nxt-domain'
import type { RunBy } from './by.js'

export type { RunBy }

export type TargetKind = 'script' | 'mastra'
export type RunTarget = { kind: TargetKind; id: string }
export type RunSource = { kind: 'main' | 'worktree'; workId?: string }

/** Respostas cruas da anamnese (`anamneses.answers`); o shape muda por produto. */
export type AnamneseAnswers = Record<string, string | string[] | number | boolean>

export type RunInput = {
  product: ProductId
  anamnese: AnamneseAnswers
  semana: number
  seed: number
  userId?: string
  includeWarmup: boolean
  includeMobility: boolean
  mobilityMinutes: 5 | 10 | 15
  /** Início da S1 (AAAA-MM-DD) quando o ciclo é medido pela data da prova: o mesmo em todas as semanas. */
  today?: string
}

export type Shas = Partial<Record<RepoKey, string>>

/** O que um runner devolve: o treino e o que ele custou. */
export type RunResult = {
  markdown: string
  json: unknown
  seed: number
  costUsd?: number
  warnings?: string[]
}

/** Interface comum dos runners (`runners/script.ts`, `runners/mastra.ts`). */
export type Runner = (input: RunInput, target: TargetOption, roots: Roots, limits?: { weeks?: number; durations?: number[] }) => Promise<RunResult>

export type RunStatus = 'running' | 'ok' | 'failed'

/** Registro em `DATA_DIR/runs/<id>.json`. */
export type RunRecord = {
  id: string
  status: RunStatus
  target: RunTarget
  source: RunSource
  input: RunInput
  markdown: string
  json: unknown
  seed: number
  durationMs: number
  costUsd?: number
  /** Sha (curto) de cada repo usado; `dirty` lista os que tinham mudança não commitada. */
  shas: Shas
  dirty?: RepoKey[]
  workId?: string
  /**
   * Quem disparou: a pessoa ou o assistente (token do operador). Só o run de cenário da
   * pessoa, no trabalho, conta como "Testado por você depois da última alteração".
   * Runs de antes deste campo não têm (e não contam).
   */
  by?: RunBy
  /** Produto do run (= `input.product`; lido direto pela aba "Testar e comparar" dos Produtos). */
  product: ProductId
  /** Cenário pronto do produto que gerou o run (lote / comparação). */
  scenarioId?: string
  compareId?: string
  /** No ar × trabalho: os dois runs do mesmo cenário/semana têm o mesmo `pairId`. */
  pairId?: string
  /** Só no run do trabalho, quando o par terminou e dá para comparar. */
  verdict?: 'melhorou' | 'piorou' | 'igual'
  /** Ciclo completo (S1…SN, mesma seed) a que o run pertence; runs antigos não têm. */
  cycleId?: string
  error?: string
  warnings?: string[]
  createdAt: string
}

export type RunSummary = Omit<RunRecord, 'markdown' | 'json'> & { title: string; passRate?: number }

export type TargetOption = RunTarget & {
  label: string
  group: string
  /** Tem aquecimento/mobilidade opcionais. */
  addons: boolean
  product: ProductId
  /** Script: pasta do pacote (relativa ao nxtapp-vps). Mastra: id do workflow e nome do export. */
  dir?: string
  workflowKey?: string | null
  /** Workflow que roda só scripts (sem LLM, custo zero). */
  free?: boolean
  /** Gerador das regras (`GENERATORS` do nxt-domain). Script: fixo; Mastra de musculação: ausente (sai da anamnese). */
  generatorId?: string
  /** Semanas do ciclo pela regra do gerador: fixo, pela data da prova ou faixa (padrão sem prova). */
  weeks?: number | 'race' | { min: number; max: number; default: number }
  /** O que a regra do gerador aceita; ausente = a regra não declara. */
  constraints?: { daysPerWeek?: number[]; durations?: number[] }
  /** Custo por semana: zero no script; faixa dos runs reais no Mastra; `none` sem histórico. */
  cost?: TargetCost
}

export type TargetCost = { kind: 'zero' } | { kind: 'history'; min: number; median: number; max: number; runs: number } | { kind: 'none' }

export type SourceOption = RunSource & { label: string; branch?: string; product?: ProductId }

export type LabCatalog = { targets: TargetOption[]; sources: SourceOption[] }

export type Scenario = {
  id: string
  label: string
  answers: AnamneseAnswers
  flags: { includeWarmup?: boolean; includeMobility?: boolean; mobilityMinutes?: 5 | 10 | 15 }
}

export type GenerateRequest = {
  target: RunTarget
  source: RunSource
  input: Partial<RunInput> & { product: ProductId; anamnese: AnamneseAnswers }
  /** Lote: vários cenários e/ou semanas; `compareWithMain` roda também na main. `cycle`: S1…SN do gerador. */
  batch?: { scenarios: string[]; semanas: number[]; compareWithMain: boolean; cycle?: boolean }
  /** Data da prova (AAAA-MM-DD): Corrida no modo prova e Força p/ Corredores medem o ciclo por ela. */
  raceDate?: string
  /** Quem disparou — a rota decide (`byOf`); o corpo só vale em chamada em processo. */
  by?: RunBy
}

export type GenerateResponse = { runIds: string[]; compareId?: string; cycleId?: string; cycleIds?: string[] }

/** Par no ar × trabalho de um cenário, gravado para a comparação. */
export type ComparePair = { pairId: string; scenarioId: string; label: string; semana: number; main: string; work: string }

export type CompareRecord = {
  id: string
  product: ProductId
  workId: string
  target: RunTarget
  by?: RunBy
  pairs: ComparePair[]
  createdAt: string
}

export type Verdict = 'melhorou' | 'piorou' | 'igual' | 'diferente' | 'pendente' | 'falhou'

export type CompareRow = {
  scenario: { id: string; label: string }
  semana: number
  main: { runId: string; status: RunStatus; score: number | null }
  work: { runId: string; status: RunStatus; score: number | null; workId: string }
  verdict: Verdict
  /** Os dois markdowns são idênticos. */
  identical: boolean
}

export type CompareView = Omit<CompareRecord, 'pairs'> & {
  rows: CompareRow[]
  counts: Record<Verdict, number>
}

/** Erro com status HTTP (pré-condição, entrada inválida, não encontrado). */
export class LabError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 422 | 502 | 503 = 400,
  ) {
    super(message)
  }
}

// --- Ciclo completo -----------------------------------------------------------------

/** Semana do ciclo como o produto a define (fase das `phases` do gerador). */
export type CycleWeekPlan = { semana: number; phaseId: string; fase: string; deload: boolean }

/** O que o gerador calcula para as respostas: nº de semanas e a fase de cada uma. */
export type CyclePlan = {
  generatorId: string
  n: number
  weeks: CycleWeekPlan[]
  /** De onde saiu o N (para a mensagem). */
  basis: string
}

/** `DATA_DIR/cycles/<id>.json`. */
export type CycleRecord = {
  id: string
  target: RunTarget
  source: RunSource
  input: RunInput
  seed: number
  /** semana → runId. */
  runs: Record<string, string>
  workId?: string
  by?: RunBy
  /** Ciclo pareado (no ar × trabalho): o do trabalho no ciclo da main e vice-versa. */
  compareWith?: string
  /** Lado do par: o `compare` da tela sai do ciclo da main. */
  side?: 'main' | 'work'
  product: ProductId
  generatorId: string
  plan: CycleWeekPlan[]
  scenarioId?: string
  title: string
  createdAt: string
}

export type CycleCheck = { text: string; passed: boolean; evidence: string; weeks?: number[] }

export type CycleMismatch = { semana: number; exercise: string; field: 'sets' | 'reps' | 'rir'; got: string; want: string }

export type CycleWeek = CycleWeekPlan & { runId: string; status: RunStatus; passRate: number | null; json: unknown }

export type CycleCompareRow = {
  semana: number
  main: { runId: string; score: number | null }
  work: { runId: string; score: number | null }
  verdict: Verdict
  changes: string[]
}

/** `GET /api/cycles/:id` (mesmo shape de `web/src/features/run/types.ts`). */
export type CycleView = {
  id: string
  title: string
  product: ProductId
  generator: string
  target: RunTarget
  source: RunSource
  seed: number
  anamnese: AnamneseAnswers
  weeks: CycleWeek[]
  checks: CycleCheck[]
  mismatches: CycleMismatch[]
  slotTiers: Record<string, string>
  durationMs: number
  costUsd?: number
  createdAt: string
  compare?: { workId: string; title: string; weeks: CycleWeek[]; rows: CycleCompareRow[] }
}
