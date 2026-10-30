import { post, request } from '~/lib/http'
import { emptyFeedback, feedbacks } from './mock'
import type { RunFeedback } from './types'

export const getFeedback = (runId: string) =>
  request<RunFeedback>(`/api/runs/${runId}/feedback`, () => feedbacks[runId] ?? emptyFeedback(runId))

export const saveFeedback = (fb: RunFeedback) =>
  post<RunFeedback>(`/api/runs/${fb.runId}/feedback`, fb, () => (feedbacks[fb.runId] = fb))

/** Manda o feedback para o operador do trabalho (ou abre um trabalho novo). */
export const sendFeedbackToAgent = (runId: string, workId?: string) =>
  post<{ workId: string; sentAt: string }>(`/api/runs/${runId}/feedback/send`, { workId }, () => ({
    workId: workId ?? 'w-015',
    sentAt: new Date().toISOString(),
  }))
