import type { AnamneseAnswers, ProductId, RunInput, RunSource, RunTarget } from '~/lib/types'
import type { Scenario } from '~/features/products/types'

export type TargetOption = RunTarget & {
  label: string
  group: string
  addons: boolean
  product: ProductId
  free?: boolean
  /** Semanas do ciclo do gerador; `race` = depende da data da prova; ausente = pelo nível da anamnese. */
  /** N fixo, 'race' (pela data da prova) ou faixa (ex.: Força p/ Corredores 4–12, padrão 8). A escolha dentro da faixa é da T05. */
  weeks?: number | 'race' | { min: number; max: number; default: number }
  /** Custo médio por semana gerada (Mastra chama LLM). */
  costPerWeekUsd?: number
}

export type SourceOption = RunSource & { label: string; branch?: string; product?: ProductId }

export type GenerateRequest = {
  target: RunTarget
  source: RunSource
  input: RunInput
  /** lote: vários cenários e/ou semanas; compare: roda também na main */
  batch?: { scenarios: string[]; semanas: number[]; compareWithMain: boolean; cycle?: boolean }
  /** Corrida: data da prova (as semanas contam para trás a partir dela). */
  raceDate?: string
}

export type GenerateResponse = { runIds: string[]; compareId?: string; cycleId?: string }

export type LabCatalog = { targets: TargetOption[]; sources: SourceOption[] }

/** Pré-condições do Mastra local na versão escolhida (`GET /api/lab/mastra`). */
export type MastraStatus = { root: string; ok: boolean; problems: string[] }

export type Preset = Scenario & { product: ProductId; source: 'spec' | 'saved'; answers: AnamneseAnswers }

export type Verdict = 'melhorou' | 'piorou' | 'igual' | 'diferente' | 'pendente' | 'falhou'

export type CompareRow = {
  scenario: { id: string; label: string }
  semana: number
  main: { runId: string; status: 'running' | 'ok' | 'failed'; score: number | null }
  work: { runId: string; status: 'running' | 'ok' | 'failed'; score: number | null; workId: string }
  verdict: Verdict
  identical: boolean
}

export type CompareView = {
  id: string
  product: ProductId
  workId: string
  target: RunTarget
  createdAt: string
  rows: CompareRow[]
  counts: Record<Verdict, number>
}

/** N de semanas a usar: faixa → padrão. */
export const weeksCount = (w: TargetOption['weeks'] | undefined, fallback: number): number =>
  w == null || w === 'race' ? fallback : typeof w === 'number' ? w : w.default
