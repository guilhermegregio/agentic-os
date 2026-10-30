// Shapes do Lab. Espelham `web/src/lib/types.ts` (Run, RunSummary, RunInput) e
// `web/src/features/lab/types.ts` (catálogo e pedido de geração): mudou aqui, muda lá.
import type { ProductId, RepoKey, Roots } from '@agentic-os/nxt-domain'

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
export type Runner = (input: RunInput, target: TargetOption, roots: Roots) => Promise<RunResult>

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
  /** Produto do run (= `input.product`; lido direto pela aba "Testar e comparar" dos Produtos). */
  product: ProductId
  /** Cenário pronto do produto que gerou o run (lote / comparação). */
  scenarioId?: string
  compareId?: string
  /** No ar × trabalho: os dois runs do mesmo cenário/semana têm o mesmo `pairId`. */
  pairId?: string
  /** Só no run do trabalho, quando o par terminou e dá para comparar. */
  verdict?: 'melhorou' | 'piorou' | 'igual'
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
}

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
  /** Lote: vários cenários e/ou semanas; `compareWithMain` roda também na main. */
  batch?: { scenarios: string[]; semanas: number[]; compareWithMain: boolean }
}

export type GenerateResponse = { runIds: string[]; compareId?: string }

/** Par no ar × trabalho de um cenário, gravado para a comparação. */
export type ComparePair = { pairId: string; scenarioId: string; label: string; semana: number; main: string; work: string }

export type CompareRecord = {
  id: string
  product: ProductId
  workId: string
  target: RunTarget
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
