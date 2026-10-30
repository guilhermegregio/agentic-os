import { post, request } from '~/lib/http'
import type { ProductId, Version } from '~/lib/types'
import { report } from './mock'
import { questionsReport } from './questions.mock'
import type { DriftCheckId, QuestionsReport, SyncReport } from './types'

export const getSync = () => request<SyncReport>('/api/sync', () => report)

/** Perguntas da anamnese do produto e o pareamento em cada lugar, na versão pedida. */
export const getQuestions = (product: ProductId, version: Version = 'main') =>
  request<QuestionsReport>(`/api/sync/questions/${product}?version=${version}`, () => questionsReport(product, version))

export const openSyncWork = (check: DriftCheckId) =>
  post<{ workId: string }>('/api/sync/works', { check }, () => ({ workId: 'w-017' }))
