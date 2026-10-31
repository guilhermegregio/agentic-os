// Espelha `server/quality/types.ts` (QualityReport e afins): mudou lá, muda aqui.
export type SuitePoint = { passRate: number; at: string; sha?: string; label: string }

export type SkillSuite = {
  skill: string
  evals: number
  base: { passRate: number; at: string | null; sha: string | null } | null
  last: { passRate: number; at: string | null; sha: string | null; source: 'main' | 'worktree'; workId?: string } | null
  delta: number | null
  trend: SuitePoint[]
  failing: string[]
  iteration?: { name: string; passRate: number | null }
  problems: string[]
}

export type VerifyStatus = 'pass' | 'fail' | 'error' | 'never' | 'running'

export type VerifyResult = {
  script: string
  status: VerifyStatus
  passed: number
  total: number
  durationMs: number
  at: string | null
  note?: string
  source: 'main' | 'worktree'
  workId?: string
  jobId?: string
}

export type QualityAction = 'eval' | 'snapshot' | 'review' | 'promote'

export type QualityJob = {
  id: string
  action: QualityAction | 'verify'
  subject: string
  source: 'main' | 'worktree'
  workId?: string
  cwd: string
  cmd: string
  procId: string | null
  status: 'running' | 'ok' | 'failed'
  exitCode: number | null
  startedAt: string
  endedAt?: string
  summary?: string
  passRate?: number
  output?: string
  log?: string[]
}

export type QualitySource = { kind: 'main' | 'worktree'; workId?: string; agentsRoot: string; mastraRoot: string; agentsWorktree: boolean; mastraWorktree: boolean }

export type QualityReport = { source: QualitySource; suites: SkillSuite[]; verify: VerifyResult[]; jobs: QualityJob[] }
