import type { RunInput, RunSource, RunTarget } from '~/lib/types'

export type TargetOption = RunTarget & { label: string; group: string; addons: boolean }

export type SourceOption = RunSource & { label: string; branch?: string }

export type Preset = {
  id: string
  label: string
  input: Partial<Omit<RunInput, 'anamnese'>> & { anamnese?: Partial<RunInput['anamnese']> }
}

export type GenerateRequest = {
  target: RunTarget
  source: RunSource
  input: RunInput
  batch?: { semanas: number[]; seeds: number[] }
}

export type GenerateResponse = { runIds: string[] }

export type LabCatalog = { targets: TargetOption[]; sources: SourceOption[]; presets: Preset[] }
