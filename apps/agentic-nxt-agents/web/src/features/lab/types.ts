import type { AnamneseAnswers, ProductId, RunInput, RunSource, RunTarget, TargetConstraints, TargetCost, WeeksSpec } from '~/lib/types'
import type { Scenario } from '~/features/products/types'

export type TargetOption = RunTarget & {
  label: string
  group: string
  addons: boolean
  product: ProductId
  /** Workflow que roda só scripts (sem LLM). */
  free?: boolean
  /** Gerador das regras. Script: fixo; Mastra de musculação: ausente (sai do nível da anamnese). */
  generatorId?: string
  /** Semanas do ciclo pela regra do gerador: N fixo, `race` (pela data da prova) ou faixa (padrão sem prova). */
  weeks?: WeeksSpec
  /** O que a regra do gerador aceita; ausente = a regra não declara. */
  constraints?: TargetConstraints
  /** Custo por semana: zero no script; faixa dos runs reais no Mastra; `none` sem histórico. */
  cost?: TargetCost
}

export type SourceOption = RunSource & { label: string; branch?: string; product?: ProductId }

export type GenerateRequest = {
  target: RunTarget
  source: RunSource
  input: RunInput
  /** lote: vários cenários e/ou semanas; compare: roda também na main */
  batch?: { scenarios: string[]; semanas: number[]; compareWithMain: boolean; cycle?: boolean }
  /** Data da prova (AAAA-MM-DD): Corrida no modo prova e Força p/ Corredores medem o ciclo por ela. */
  raceDate?: string
}

export type GenerateResponse = { runIds: string[]; compareId?: string; cycleId?: string; cycleIds?: string[] }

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
