import { post, request } from '~/lib/http'
import { report } from './mock'
import type { QualityAction, QualityReport } from './types'

export const getQuality = () => request<QualityReport>('/api/quality', () => report)

/** eval = grade_runs.py da skill; review = eval-review; promote = last vira base (com confirmação). */
export const runQualityAction = (action: QualityAction, skill: string) =>
  post<{ jobId: string }>(`/api/quality/${action}`, { skill }, () => ({ jobId: `job-${action}-${skill}` }))

export const runVerify = (script: string) => post<{ jobId: string }>('/api/quality/verify', { script }, () => ({ jobId: `job-verify-${script}` }))
