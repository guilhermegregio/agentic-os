import { post, request } from '~/lib/http'
import { finishJob, jobs, report, startJob } from './mock'
import type { QualityAction, QualityJob, QualityReport } from './types'

const q = (workId?: string) => (workId ? `?workId=${encodeURIComponent(workId)}` : '')

export const getQuality = (workId?: string) => request<QualityReport>(`/api/quality${q(workId)}`, () => report(workId))

type Started = { jobId: string; job: QualityJob }

/** eval = grade_runs.py; snapshot = iteração → last; review = base × last; promote = last → base (exige `confirm` = skill). */
export const runQualityAction = (action: QualityAction, skill: string, opts: { workId?: string; confirm?: string } = {}) =>
  post<Started>(`/api/quality/${action}`, { skill, ...opts }, () => startJob(action, skill, opts.workId))

export const runVerify = (script: string, workId?: string) => post<Started>('/api/quality/verify', { script, workId }, () => startJob('verify', script, workId))

export const getJob = (id: string) => request<QualityJob>(`/api/quality/jobs/${id}`, () => finishJob(id) ?? jobs[id])

export const reviewUrl = (skill: string, workId?: string) => `/api/quality/review?skill=${encodeURIComponent(skill)}${workId ? `&workId=${encodeURIComponent(workId)}` : ''}`
