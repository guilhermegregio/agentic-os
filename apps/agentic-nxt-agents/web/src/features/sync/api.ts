import { post, request } from '~/lib/http'
import type { ProductId, Version } from '~/lib/types'
import { report } from './mock'
import { questionsReport } from './questions.mock'
import type { DriftCheckId, QuestionsReport, SyncReport } from './types'

/** Checagens + matriz do catálogo, na main (`root=main`) ou nos worktrees de um trabalho. Cache curto no server. */
export const getSync = (root = 'main') => request<SyncReport>(`/api/sync?root=${encodeURIComponent(root)}`, () => report)

/** Roda as checagens de novo, ignorando o cache. */
export const refreshSync = (root = 'main') => post<SyncReport>('/api/sync/refresh', { root }, () => ({ ...report, generatedAt: new Date().toISOString() }))

/** Perguntas da anamnese do produto e o pareamento em cada lugar, na versão pedida. */
export const getQuestions = (product: ProductId, version: Version = 'main') =>
  request<QuestionsReport>(`/api/sync/questions/${product}?version=${version}`, () => questionsReport(product, version))

/** Cria o trabalho de sync da checagem (ou devolve o que já existe, com `existing`). */
export const openSyncWork = (check: DriftCheckId) =>
  post<{ workId: string; existing: boolean }>('/api/sync/works', { check }, () => ({ workId: 'w-017', existing: false }))
