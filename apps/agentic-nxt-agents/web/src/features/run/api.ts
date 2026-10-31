import { post, request } from '~/lib/http'
import type { Run, RunSummary } from '~/lib/types'
import { rerunSameSeed } from '~/features/feedback/api'
import { fallbackValidation, history, runs, validations } from './mock'
import type { CardsRoot, RunValidation } from './types'

export const getRun = (id: string) => request<Run>(`/api/runs/${id}`, () => runs.find((r) => r.id === id) ?? runs[0])

export const listRuns = () => request<RunSummary[]>('/api/runs', () => history)

/** Raiz dos cards do run: main (cards deste web) ou o Vite de preview do worktree do app. */
export const getCardsRoot = (runId: string) =>
  request<CardsRoot>(`/api/preview/cards?runId=${encodeURIComponent(runId)}`, () => ({
    runId,
    kind: 'main',
    root: import.meta.env.VITE_NXT_APP_ROOT,
    url: null,
    ready: true,
  }))

export const getValidation = (id: string) =>
  request<RunValidation>(`/api/runs/${id}/validation`, () => validations[id] ?? fallbackValidation(id))

export const revalidate = (id: string) =>
  post<RunValidation>(`/api/runs/${id}/validation`, {}, () => validations[id] ?? fallbackValidation(id))

/**
 * Rerun (mesma seed): o mesmo fluxo do painel de Feedback — o server gera um run novo
 * com a mesma entrada, seed, gerador e versão. Devolve a rota do run novo já
 * comparando com o anterior.
 */
export async function rerunAndCompare(runId: string): Promise<string> {
  const r = await rerunSameSeed(runId)
  return `/runs/${r.runId}?compare=${encodeURIComponent(r.previousId)}`
}
