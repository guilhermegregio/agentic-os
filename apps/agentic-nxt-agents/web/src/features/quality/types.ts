export type SkillSuite = {
  skill: string
  evals: number
  base: { passRate: number; at: string; sha: string }
  last: { passRate: number; at: string; sha: string; source: 'main' | 'worktree'; workId?: string }
  trend: number[]
  failing: string[]
}

export type VerifyResult = {
  script: string
  status: 'pass' | 'fail' | 'error'
  passed: number
  total: number
  durationMs: number
  at: string
  note?: string
}

export type QualityReport = { suites: SkillSuite[]; verify: VerifyResult[] }

export type QualityAction = 'eval' | 'review' | 'promote'
