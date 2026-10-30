import type { ProductId, RunInput, RunSource, RunTarget } from '~/lib/types'

export type TargetOption = RunTarget & { label: string; group: string; addons: boolean; product: ProductId }

export type SourceOption = RunSource & { label: string; branch?: string; product?: ProductId }

export type GenerateRequest = {
  target: RunTarget
  source: RunSource
  input: RunInput
  /** lote: vários cenários e/ou semanas; compare: roda também na main */
  batch?: { scenarios: string[]; semanas: number[]; compareWithMain: boolean }
}

export type GenerateResponse = { runIds: string[] }

export type LabCatalog = { targets: TargetOption[]; sources: SourceOption[] }
