export type SyncLayer = 'skill' | 'script' | 'agent' | 'workflow' | 'anamnese'

export type CellState = 'ok' | 'drift' | 'missing' | 'n/a'

export type MatrixCell = { state: CellState; ref?: string; note?: string }

export type ModalityRow = { id: string; label: string; cells: Record<SyncLayer, MatrixCell> }

export type DriftCheckId = 'anamnese-vocab' | 'skill-bundle' | 'skill-vs-script' | 'output-schema' | 'verify-paths'

export type DriftCheck = {
  id: DriftCheckId
  title: string
  ok: boolean
  summary: string
  details: string[]
  checkedAt: string
  openWorkId?: string
}

export type SyncReport = { matrix: ModalityRow[]; checks: DriftCheck[]; generatedAt: string }
