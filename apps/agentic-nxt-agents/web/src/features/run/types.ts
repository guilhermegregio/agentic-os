export type Expectation = { text: string; passed: boolean; evidence: string }

export type RunValidation = {
  runId: string
  grader: string
  passRate: number
  expectations: Expectation[]
  ranAt: string
}

/** `GET /api/preview/cards` (server/preview): de onde vêm os componentes dos cards. */
export type CardsRoot = {
  runId: string
  kind: 'main' | 'worktree'
  root: string
  workId?: string
  /** Base do Vite de preview do worktree; `null` = cards deste web (main). */
  url: string | null
  ready: boolean
  warning?: string
}

/** Mensagem da tela Run para o iframe de preview (dia/seção a mostrar). */
export type CardsMessage = { type: 'nxtag:cards'; day: number; section: 'warmup' | 'workouts' | 'mobility' }

// --- Ciclo: S1…SN do mesmo aluno e da mesma seed -----------------------------------

export type CycleWeek = {
  semana: number
  /** Fase como o produto a define (`phases` do gerador). */
  phaseId: string
  fase: string
  /** Só true onde o produto nomeia a fase como deload. */
  deload: boolean
  runId: string
  status: 'ok' | 'failed' | 'running'
  passRate: number | null
  /** `json` do run daquela semana (vai direto para os cards do app); `null` enquanto gera ou se falhou. */
  json: import('~/lib/types').RunJson | null
}

export type CycleCheck = { text: string; passed: boolean; evidence: string; weeks?: number[] }

/** Uma célula da periodização que não bate (semana × exercício × campo). */
export type CycleMismatch = { semana: number; exercise: string; field: 'sets' | 'reps' | 'rir'; got: string; want: string }

export type CycleVerdict = 'melhorou' | 'piorou' | 'igual' | 'diferente' | 'pendente' | 'falhou'

export type CycleCompareRow = { semana: number; main: { runId: string; score: number | null }; work: { runId: string; score: number | null }; verdict: CycleVerdict; changes: string[] }

export type Cycle = {
  id: string
  title: string
  product: import('~/lib/types').ProductId
  generator: string
  target: import('~/lib/types').RunTarget
  source: import('~/lib/types').RunSource
  seed: number
  anamnese: import('~/lib/types').AnamneseAnswers
  weeks: CycleWeek[]
  checks: CycleCheck[]
  mismatches: CycleMismatch[]
  /** Tier de cada posição (`<sessionDay>-<índice>`), para a tabela de progressão. */
  slotTiers: Record<string, string>
  durationMs: number
  costUsd?: number
  createdAt: string
  /** Mesmo ciclo gerado na cópia de um trabalho (no ar × trabalho). */
  compare?: { workId: string; title: string; weeks: CycleWeek[]; rows: CycleCompareRow[] }
}
