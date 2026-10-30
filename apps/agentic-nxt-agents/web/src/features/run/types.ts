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
