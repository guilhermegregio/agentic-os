import { daysAgo, hoursAgo, minutesAgo } from '~/mock/clock'
import type { QualityAction, QualityJob, QualityReport, SkillSuite } from './types'

type Point = [passRate: number, at: string, sha: string, workId?: string]

function suite(skill: string, evals: number, base: Point, last: Point, trend: number[], failing: string[]): SkillSuite {
  return {
    skill,
    evals,
    base: { passRate: base[0], at: base[1], sha: base[2] },
    last: { passRate: last[0], at: last[1], sha: last[2], source: last[3] ? 'worktree' : 'main', ...(last[3] ? { workId: last[3] } : {}) },
    delta: Math.round((last[0] - base[0]) * 1000) / 1000,
    trend: trend.map((passRate, i) => ({ passRate, at: daysAgo(trend.length - i), label: `last #${i + 1}` })),
    failing,
    problems: [],
  }
}

const suites: SkillSuite[] = [
  suite('nxt-lift-iniciante', 18, [0.94, daysAgo(12), '4e1a9c2'], [0.94, daysAgo(2), '4e1a9c2'], [0.83, 0.89, 0.89, 0.94, 0.94], ['iniciante-2x-w6']),
  suite('nxt-lift-iniciante-lesao', 21, [0.9, daysAgo(12), '4e1a9c2'], [0.95, daysAgo(1), '77b0e13'], [0.81, 0.86, 0.9, 0.9, 0.95], ['joelho-active-w2']),
  suite('nxt-lift-intermediario', 24, [0.96, daysAgo(12), '4e1a9c2'], [0.96, daysAgo(3), '4e1a9c2'], [0.92, 0.96, 0.96, 0.96], []),
  suite('nxt-lift-intermediario-lesao', 24, [0.92, daysAgo(12), '4e1a9c2'], [0.88, hoursAgo(4), 'c19d2a0'], [0.92, 0.92, 0.9, 0.88], ['joelho-active-w3', 'joelho-healed-w5', 'quadril-active-w1']),
  suite('nxt-lift-avancado', 20, [1, daysAgo(12), '4e1a9c2'], [1, daysAgo(2), '4e1a9c2'], [0.95, 1, 1, 1], []),
  suite('nxt-lift-avancado-lesao', 23, [0.87, daysAgo(12), '4e1a9c2'], [0.94, minutesAgo(11), 'a17c3e0', 'w-014'], [0.78, 0.83, 0.87, 0.87, 0.91, 0.94], ['ombro-active-w4']),
  suite('nxt-lift-warmup', 12, [1, daysAgo(20), '3a0b7e1'], [1, daysAgo(5), '3a0b7e1'], [1, 1, 1], []),
  suite('nxt-lift-mobility', 15, [0.93, daysAgo(20), '3a0b7e1'], [0.97, hoursAgo(3), 'e4f9c21', 'w-012'], [0.87, 0.93, 0.93, 0.97], []),
  suite('nxt-run', 16, [0.88, daysAgo(30), '91d3f0a'], [0.81, daysAgo(6), '91d3f0a'], [0.88, 0.88, 0.81], ['10k-iniciante-w2', 'meia-avancado-w4', 'pace-zone-z5']),
]

export const report = (workId?: string): QualityReport => ({
  source: { kind: workId ? 'worktree' : 'main', ...(workId ? { workId } : {}), agentsRoot: '~/code/nxt-training-agents', mastraRoot: '~/code/nxtapp-vps', agentsWorktree: !!workId, mastraWorktree: !!workId },
  suites,
  verify: [
    { script: 'nxt-lift-beginer-script', status: 'error', passed: 0, total: 0, durationMs: 310, at: hoursAgo(20), note: 'verify.ts: ENOENT ../../nxt-lift-iniciante/scripts/grade_runs.py', source: 'main' },
    { script: 'nxt-lift-beginer-lesao-script', status: 'error', passed: 0, total: 0, durationMs: 290, at: hoursAgo(20), note: 'verify.ts: ENOENT grade_runs.py (verify-paths)', source: 'main' },
    { script: 'nxt-lift-intermediate-script', status: 'pass', passed: 18, total: 18, durationMs: 4_210, at: hoursAgo(5), source: 'main' },
    { script: 'nxt-lift-intermediate-lesao-script', status: 'fail', passed: 22, total: 24, durationMs: 5_030, at: hoursAgo(4), note: 'divergência com a skill (skill-vs-script)', source: 'main' },
    { script: 'nxt-lift-advanced-script', status: 'pass', passed: 14, total: 14, durationMs: 3_870, at: hoursAgo(2), source: 'main' },
    { script: 'nxt-lift-advanced-lesao-script', status: 'pass', passed: 14, total: 14, durationMs: 3_990, at: minutesAgo(15), note: 'worktree w-014', source: 'worktree', workId: 'w-014' },
    { script: 'nxt-lift-warmup-script', status: 'pass', passed: 9, total: 9, durationMs: 1_120, at: daysAgo(5), source: 'main' },
    { script: 'nxt-lift-mobility-script', status: 'pass', passed: 22, total: 22, durationMs: 2_480, at: hoursAgo(3), note: 'worktree w-012', source: 'worktree', workId: 'w-012' },
    { script: 'nxt-run-script', status: 'pass', passed: 11, total: 11, durationMs: 2_010, at: daysAgo(6), source: 'main' },
    { script: 'nxt-strength-runners-script', status: 'pass', passed: 8, total: 8, durationMs: 1_760, at: daysAgo(9), source: 'main' },
  ],
  jobs: Object.values(jobs).filter((j) => j.workId === workId),
})

export const jobs: Record<string, QualityJob> = {}

export function startJob(action: QualityAction | 'verify', subject: string, workId?: string) {
  const id = `job-${action}-${subject}-${Date.now().toString(36)}`
  jobs[id] = { id, action, subject, source: workId ? 'worktree' : 'main', ...(workId ? { workId } : {}), cwd: '', cmd: `${action} ${subject}`, procId: 'proc-mock', status: 'running', exitCode: null, startedAt: new Date().toISOString() }
  return { jobId: id, job: jobs[id] }
}

/** No mock o job termina na primeira consulta. */
export function finishJob(id: string): QualityJob | undefined {
  const j = jobs[id]
  if (!j || j.status !== 'running') return j
  jobs[id] = { ...j, status: 'ok', exitCode: 0, endedAt: new Date().toISOString(), summary: j.action === 'eval' ? 'pass-rate 94% (mock)' : 'ok (mock)', ...(j.action === 'eval' ? { passRate: 0.94 } : {}) }
  return jobs[id]
}
