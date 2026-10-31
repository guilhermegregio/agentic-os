import { post, request } from '~/lib/http'
import { emptyFeedback, feedbacks } from './mock'
import type { RerunResult, RunFeedback, SendResult } from './types'

export const getFeedback = (runId: string) =>
  request<RunFeedback>(`/api/runs/${runId}/feedback`, () => feedbacks[runId] ?? emptyFeedback(runId))

export const saveFeedback = (fb: RunFeedback) =>
  post<RunFeedback>(`/api/runs/${fb.runId}/feedback`, fb, () => (feedbacks[fb.runId] = { ...fb, updatedAt: new Date().toISOString() }))

/** Manda run + verificações + feedback para a conversa do operador do trabalho do run. */
export const sendFeedbackToAgent = (runId: string, workId?: string) =>
  post<SendResult>(`/api/runs/${runId}/feedback/send`, workId ? { workId } : {}, () => {
    const sentAt = new Date().toISOString()
    feedbacks[runId] = { ...(feedbacks[runId] ?? emptyFeedback(runId)), sentToAgentAt: sentAt, sentToWork: workId ?? 'w-014' }
    return { workId: workId ?? 'w-014', sentAt }
  })

/** Novo run com a mesma entrada, seed, gerador e versão. */
export const rerunSameSeed = (runId: string) => post<RerunResult>(`/api/runs/${runId}/rerun`, {}, () => ({ runId, previousId: runId, seed: 0 }))

/** `feedback.json` no formato do eval-viewer (download). */
export const feedbackExportUrl = (runId: string) => `/api/runs/${runId}/feedback/export`
