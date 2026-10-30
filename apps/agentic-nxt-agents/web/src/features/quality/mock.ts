import { daysAgo, hoursAgo, minutesAgo } from '~/mock/clock'
import type { QualityReport } from './types'

export const report: QualityReport = {
  suites: [
    { skill: 'nxt-lift-iniciante', evals: 18, base: { passRate: 0.94, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 0.94, at: daysAgo(2), sha: '4e1a9c2', source: 'main' }, trend: [0.83, 0.89, 0.89, 0.94, 0.94], failing: ['iniciante-2x-w6'] },
    { skill: 'nxt-lift-iniciante-lesao', evals: 21, base: { passRate: 0.9, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 0.95, at: daysAgo(1), sha: '77b0e13', source: 'main' }, trend: [0.81, 0.86, 0.9, 0.9, 0.95], failing: ['joelho-active-w2'] },
    { skill: 'nxt-lift-intermediario', evals: 24, base: { passRate: 0.96, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 0.96, at: daysAgo(3), sha: '4e1a9c2', source: 'main' }, trend: [0.92, 0.96, 0.96, 0.96], failing: [] },
    { skill: 'nxt-lift-intermediario-lesao', evals: 24, base: { passRate: 0.92, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 0.88, at: hoursAgo(4), sha: 'c19d2a0', source: 'main' }, trend: [0.92, 0.92, 0.9, 0.88], failing: ['joelho-active-w3', 'joelho-healed-w5', 'quadril-active-w1'] },
    { skill: 'nxt-lift-avancado', evals: 20, base: { passRate: 1, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 1, at: daysAgo(2), sha: '4e1a9c2', source: 'main' }, trend: [0.95, 1, 1, 1], failing: [] },
    { skill: 'nxt-lift-avancado-lesao', evals: 23, base: { passRate: 0.87, at: daysAgo(12), sha: '4e1a9c2' }, last: { passRate: 0.94, at: minutesAgo(11), sha: 'a17c3e0', source: 'worktree', workId: 'w-014' }, trend: [0.78, 0.83, 0.87, 0.87, 0.91, 0.94], failing: ['ombro-active-w4'] },
    { skill: 'nxt-lift-warmup', evals: 12, base: { passRate: 1, at: daysAgo(20), sha: '3a0b7e1' }, last: { passRate: 1, at: daysAgo(5), sha: '3a0b7e1', source: 'main' }, trend: [1, 1, 1], failing: [] },
    { skill: 'nxt-lift-mobility', evals: 15, base: { passRate: 0.93, at: daysAgo(20), sha: '3a0b7e1' }, last: { passRate: 0.97, at: hoursAgo(3), sha: 'e4f9c21', source: 'worktree', workId: 'w-012' }, trend: [0.87, 0.93, 0.93, 0.97], failing: [] },
    { skill: 'nxt-run', evals: 16, base: { passRate: 0.88, at: daysAgo(30), sha: '91d3f0a' }, last: { passRate: 0.81, at: daysAgo(6), sha: '91d3f0a', source: 'main' }, trend: [0.88, 0.88, 0.81], failing: ['10k-iniciante-w2', 'meia-avancado-w4', 'pace-zone-z5'] },
  ],
  verify: [
    { script: 'nxt-lift-beginer-script', status: 'error', passed: 0, total: 0, durationMs: 310, at: hoursAgo(20), note: 'verify.ts: ENOENT ../../nxt-lift-iniciante/scripts/grade_runs.py' },
    { script: 'nxt-lift-beginer-lesao-script', status: 'error', passed: 0, total: 0, durationMs: 290, at: hoursAgo(20), note: 'verify.ts: ENOENT grade_runs.py (verify-paths)' },
    { script: 'nxt-lift-intermediate-script', status: 'pass', passed: 18, total: 18, durationMs: 4_210, at: hoursAgo(5) },
    { script: 'nxt-lift-intermediate-lesao-script', status: 'fail', passed: 22, total: 24, durationMs: 5_030, at: hoursAgo(4), note: 'divergência com a skill (skill-vs-script)' },
    { script: 'nxt-lift-advanced-script', status: 'pass', passed: 14, total: 14, durationMs: 3_870, at: hoursAgo(2) },
    { script: 'nxt-lift-advanced-lesao-script', status: 'pass', passed: 14, total: 14, durationMs: 3_990, at: minutesAgo(15), note: 'worktree w-014' },
    { script: 'nxt-lift-warmup-script', status: 'pass', passed: 9, total: 9, durationMs: 1_120, at: daysAgo(5) },
    { script: 'nxt-lift-mobility-script', status: 'pass', passed: 22, total: 22, durationMs: 2_480, at: hoursAgo(3), note: 'worktree w-012' },
    { script: 'nxt-run-script', status: 'pass', passed: 11, total: 11, durationMs: 2_010, at: daysAgo(6) },
    { script: 'nxt-strength-runners-script', status: 'pass', passed: 8, total: 8, durationMs: 1_760, at: daysAgo(9) },
  ],
}
