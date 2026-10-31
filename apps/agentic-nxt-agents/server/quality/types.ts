// Shapes da feature Qualidade. Espelham `web/src/features/run/types.ts` (RunValidation),
// `web/src/features/feedback/types.ts` e `web/src/features/quality/types.ts`: mudou
// aqui, muda lá. O run vem da feature lab (`GET /api/runs/:id`), lido pela API dela.
import type { ProductId, RepoKey } from '@agentic-os/nxt-domain'

/** O mínimo do `RunRecord` do Lab que a qualidade lê. */
export type RunLite = {
  id: string
  status: 'running' | 'ok' | 'failed'
  target: { kind: 'script' | 'mastra'; id: string }
  source: { kind: 'main' | 'worktree'; workId?: string }
  input: {
    product: ProductId
    anamnese: Record<string, unknown>
    semana: number
    seed: number
    includeWarmup?: boolean
    includeMobility?: boolean
    mobilityMinutes?: number
    userId?: string
  }
  markdown: string
  json: unknown
  seed: number
  shas?: Partial<Record<RepoKey, string>>
  workId?: string
  product?: ProductId
  createdAt: string
}

export type ExpectationSource = 'grader' | 'format'
export type Expectation = { text: string; passed: boolean; evidence: string; source: ExpectationSource }

/** `GET /api/runs/:id/validation`: o pass-rate entra no veredito melhorou/piorou do Lab. */
export type RunValidation = {
  runId: string
  /** Rótulo legível do que validou (skill + script + versão). */
  grader: string
  /** Skill do `nxt-training-agents` cujo `grade_runs.py` rodou; `null` = sem grader para o alvo. */
  skill: string | null
  /** Por que o grader da skill não rodou (sem skill para o alvo, script ausente, erro). */
  graderNote?: string
  /** Entrada que o grader recebeu no `eval_metadata.json`. */
  graderInputs?: Record<string, unknown>
  /** Raiz do `nxt-training-agents` usada (main ou worktree do trabalho). */
  agentsRoot: string
  passRate: number
  expectations: Expectation[]
  format: { ok: boolean; checked: string; problems: string[] }
  ranAt: string
}

export type Rating = { score: number; comment: string }

/** Feedback do run em `DATA_DIR/quality/feedback/<runId>.json`. */
export type RunFeedback = {
  runId: string
  run: Rating
  days: Record<string, Rating>
  exercises: Record<string, Rating>
  updatedAt?: string
  sentToAgentAt?: string
  sentToWork?: string
}

/** `feedback.json` do eval-viewer do skill-creator. */
export type EvalViewerFeedback = {
  reviews: { run_id: string; feedback: string; timestamp: string }[]
  status: 'complete' | 'in_progress'
}

export type QualitySource = { kind: 'main' | 'worktree'; workId?: string; agentsRoot: string; mastraRoot: string; agentsWorktree: boolean; mastraWorktree: boolean }

export type SuitePoint = { passRate: number; at: string; sha?: string; label: string }

export type SkillSuite = {
  skill: string
  evals: number
  base: { passRate: number; at: string | null; sha: string | null } | null
  last: { passRate: number; at: string | null; sha: string | null; source: 'main' | 'worktree'; workId?: string } | null
  /** Último − base (pontos de 0 a 1); `null` sem um dos dois. */
  delta: number | null
  /** Histórico do pass-rate, do mais antigo ao mais novo (commits do `last/` + evals rodados aqui). */
  trend: SuitePoint[]
  failing: string[]
  /** Maior `iteration-N` existente (não versionada), com o pass-rate se já foi corrigida. */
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
  /** Motivo de não ter rodado/ter quebrado, ou a linha de resumo. */
  note?: string
  source: 'main' | 'worktree'
  workId?: string
  jobId?: string
}

export type QualityAction = 'eval' | 'snapshot' | 'review' | 'promote' | 'verify'
export type JobStatus = 'running' | 'ok' | 'failed'

export type QualityJob = {
  id: string
  action: QualityAction
  /** Skill (eval/snapshot/review/promote) ou script (verify). */
  subject: string
  source: 'main' | 'worktree'
  workId?: string
  cwd: string
  cmd: string
  procId: string | null
  status: JobStatus
  exitCode: number | null
  startedAt: string
  endedAt?: string
  /** Resumo do resultado (pass-rate do eval, X/Y do verify, caminho do review). */
  summary?: string
  passRate?: number
  /** Diretório da iteração corrigida (eval) ou HTML gerado (review). */
  output?: string
  log?: string[]
}

export type QualityReport = { source: QualitySource; suites: SkillSuite[]; verify: VerifyResult[]; jobs: QualityJob[] }

/** Erro com status HTTP. */
export class QualityError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 422 = 400,
  ) {
    super(message)
  }
}
