import { post, request } from '~/lib/http'
import type { Run, RunSummary } from '~/lib/types'
import { fallbackValidation, history, runs, validations } from './mock'
import type { RunValidation } from './types'

export const getRun = (id: string) => request<Run>(`/api/runs/${id}`, () => runs.find((r) => r.id === id) ?? runs[0])

export const listRuns = () => request<RunSummary[]>('/api/runs', () => history)

export const getValidation = (id: string) =>
  request<RunValidation>(`/api/runs/${id}/validation`, () => validations[id] ?? fallbackValidation(id))

export const revalidate = (id: string) =>
  post<RunValidation>(`/api/runs/${id}/validation`, {}, () => validations[id] ?? fallbackValidation(id))
