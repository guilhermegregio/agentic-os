import { post, request } from '~/lib/http'
import { report } from './mock'
import type { DriftCheckId, SyncReport } from './types'

export const getSync = () => request<SyncReport>('/api/sync', () => report)

export const openSyncWork = (check: DriftCheckId) =>
  post<{ workId: string }>('/api/sync/works', { check }, () => ({ workId: 'w-015' }))
