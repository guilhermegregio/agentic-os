import type { ProductId, Version } from '~/lib/types'

// --- Perguntas da anamnese × lugares onde precisam estar pareadas -------------

/** Lugares onde uma pergunta da anamnese aparece (ou deveria aparecer). */
export type Surface = 'anamnese' | 'resumo' | 'preferencias' | 'mastra' | 'gerador'

export type SurfaceState = 'ok' | 'diff' | 'missing' | 'free' | 'n/a'

export type QuestionOption = { value: string; label: string; description?: string; change?: 'added' | 'removed' }

export type SurfaceCell = {
  state: SurfaceState
  /** Resumo em linguagem simples (o que a pessoa não técnica lê). */
  text: string
  /** Valores aceitos/mostrados naquele lugar, quando é uma lista. */
  values?: string[]
  /** Arquivo/símbolo onde isso vive (detalhe técnico). */
  ref?: string
}

export type Question = {
  key: string
  section: string
  title: string
  kind: 'single' | 'multi' | 'number' | 'date' | 'boolean'
  options: QuestionOption[]
  surfaces: Record<Surface, SurfaceCell>
  change?: 'added' | 'removed' | 'changed'
}

export type QuestionsReport = {
  product: ProductId
  version: Version
  questions: Question[]
  /** Versões disponíveis para comparar (main + trabalhos que mexem na anamnese). */
  versions: { id: Version; label: string }[]
}

// --- Checagens técnicas (drift entre repos) -----------------------------------

export type DriftCheckId = 'anamnese-vocab' | 'preferences-vocab' | 'skill-bundle' | 'skill-vs-script' | 'output-schema' | 'verify-paths' | 'rules-parity' | 'cycle-weeks'

export type DriftCheck = {
  id: DriftCheckId
  title: string
  ok: boolean
  summary: string
  details: string[]
  checkedAt: string
  product?: ProductId
  openWorkId?: string
}

/** Linha da matriz produto × {anamnese, workflow, scripts, skills, agents} do catálogo. */
export type MatrixRow = { product: ProductId; anamnese: string; workflow: string | null; scripts: string[]; skills: string[]; agents: string[] }

export type SyncReport = {
  /** `main` ou o id do trabalho cujos worktrees foram checados. */
  root: string
  checks: DriftCheck[]
  matrix: MatrixRow[]
  generatedAt: string
}
