// Suites de eval por skill, lidas de `evaluations/<skill>/{base,last,iteration-N}` do
// nxt-training-agents da versão escolhida (só leitura): pass-rate do `benchmark.json`,
// casos falhando do `last`, e a tendência pelos commits do `last/benchmark.json` mais os
// evals rodados por esta tela (`DATA_DIR/quality/history.json`).
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execCmd, type Exec } from './grader.js'
import type { HistoryEntry } from './store.js'
import type { SkillSuite, SuitePoint } from './types.js'

type BenchRun = { eval_id?: number; eval_name?: string; configuration?: string; result?: { pass_rate?: number } }
/** Dois formatos: o do skill-creator (`runs` + `run_summary`) e o resumido (`pass_rate`, `evals_total`). */
export type Benchmark = { runs?: BenchRun[]; run_summary?: { with_skill?: { pass_rate?: { mean?: number } } }; pass_rate?: number; evals_total?: number }

const CONFIG = 'with_skill'

export function benchPassRate(b: Benchmark | null): number | null {
  const mean = b?.run_summary?.[CONFIG]?.pass_rate?.mean
  if (typeof mean === 'number') return mean
  if (typeof b?.pass_rate === 'number') return b.pass_rate
  const runs = (b?.runs ?? []).filter((r) => (r.configuration ?? CONFIG) === CONFIG && typeof r.result?.pass_rate === 'number')
  return runs.length ? runs.reduce((s, r) => s + r.result!.pass_rate!, 0) / runs.length : null
}

const evalsOf = (b: Benchmark | null) => (b?.runs ?? []).filter((r) => (r.configuration ?? CONFIG) === CONFIG)
export const failingOf = (b: Benchmark | null) =>
  evalsOf(b)
    .filter((r) => (r.result?.pass_rate ?? 0) < 1)
    .map((r) => (r.eval_name && r.eval_name !== `eval-${r.eval_id}` ? r.eval_name : `eval-${r.eval_id}`))

type Grading = { expectations?: { passed?: boolean }[]; summary?: { pass_rate?: number } }

/** Casos do diretório pelos `eval-K/with_skill/grading.json` (benchmark sem `runs`). */
export async function gradedCases(dir: string): Promise<{ name: string; passRate: number }[]> {
  const evals = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^eval-\d+$/.test(e.name))
  const out = await Promise.all(
    evals.map(async (e) => {
      const g = await readFile(join(dir, e.name, CONFIG, 'grading.json'), 'utf8').then((s) => JSON.parse(s) as Grading).catch(() => null)
      if (!g) return null
      const ex = g.expectations ?? []
      const pr = typeof g.summary?.pass_rate === 'number' ? g.summary.pass_rate : ex.length ? ex.filter((x) => x.passed).length / ex.length : null
      if (pr == null) return null
      const meta = await readFile(join(dir, e.name, 'eval_metadata.json'), 'utf8').then((s) => JSON.parse(s) as { eval_name?: string }).catch(() => null)
      return { name: meta?.eval_name || e.name, passRate: pr }
    }),
  )
  return out.filter((x): x is { name: string; passRate: number } => !!x).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export async function readBench(dir: string): Promise<Benchmark | null> {
  try {
    return JSON.parse(await readFile(join(dir, 'benchmark.json'), 'utf8')) as Benchmark
  } catch {
    return null
  }
}

async function git(exec: Exec, root: string, args: string[]): Promise<string | null> {
  const r = await exec('git', ['-C', root, ...args], { cwd: root, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, timeoutMs: 15_000 })
  return r.code === 0 ? r.stdout : null
}

/** Commit mais recente que tocou o caminho: `{ sha, at }`. */
async function lastCommit(exec: Exec, root: string, rel: string): Promise<{ sha: string; at: string } | null> {
  const out = (await git(exec, root, ['log', '-1', '--format=%h%x09%cI', '--', rel]))?.trim()
  if (!out) return null
  const [sha, at] = out.split('\t')
  return { sha, at }
}

/** Pass-rate do `last/benchmark.json` em cada commit (até `max`), do mais antigo ao mais novo. */
async function committedTrend(exec: Exec, root: string, rel: string, max = 8): Promise<SuitePoint[]> {
  const out = await git(exec, root, ['log', `-${max}`, '--format=%h%x09%cI', '--', rel])
  if (!out) return []
  const points: SuitePoint[] = []
  for (const line of out.trim().split('\n').filter(Boolean).reverse()) {
    const [sha, at] = line.split('\t')
    const raw = await git(exec, root, ['show', `${sha}:${rel}`])
    let pr: number | null = null
    try {
      pr = raw ? benchPassRate(JSON.parse(raw) as Benchmark) : null
    } catch {
      /* benchmark inválido nesse commit */
    }
    if (pr != null) points.push({ passRate: pr, at, sha, label: `last @${sha}` })
  }
  return points
}

const ITER_RE = /^iteration-(\d+)$/

export async function latestIteration(evalDir: string): Promise<string | null> {
  const names = (await readdir(evalDir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && ITER_RE.test(e.name)).map((e) => e.name)
  names.sort((a, b) => Number(ITER_RE.exec(a)![1]) - Number(ITER_RE.exec(b)![1]))
  return names.at(-1) ?? null
}

export async function listSkills(agentsRoot: string): Promise<string[]> {
  const dir = join(agentsRoot, 'evaluations')
  const all = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
  return all.sort()
}

export async function readSuite(o: {
  agentsRoot: string
  skill: string
  source: 'main' | 'worktree'
  workId?: string
  history: HistoryEntry[]
  exec?: Exec
}): Promise<SkillSuite> {
  const exec = o.exec ?? execCmd
  const evalDir = join(o.agentsRoot, 'evaluations', o.skill)
  const problems: string[] = []
  const [baseB, lastB] = await Promise.all([readBench(join(evalDir, 'base')), readBench(join(evalDir, 'last'))])
  const relLast = `evaluations/${o.skill}/last/benchmark.json`
  const [baseC, lastC, trendC] = await Promise.all([
    lastCommit(exec, o.agentsRoot, `evaluations/${o.skill}/base/benchmark.json`),
    lastCommit(exec, o.agentsRoot, relLast),
    committedTrend(exec, o.agentsRoot, relLast),
  ])
  const basePr = benchPassRate(baseB)
  const lastPr = benchPassRate(lastB)
  if (basePr == null) problems.push(existsSync(join(evalDir, 'base')) ? 'base sem benchmark.json' : 'sem base (rode eval-promote)')
  if (lastPr == null) problems.push(existsSync(join(evalDir, 'last')) ? 'last sem benchmark.json' : 'sem last (rode eval-snapshot)')
  if (!existsSync(join(o.agentsRoot, 'skills', o.skill, 'scripts', 'grade_runs.py'))) problems.push('skill sem scripts/grade_runs.py')

  // benchmark resumido: contagem e casos falhando saem dos grading.json do last
  const lastCases = evalsOf(lastB).length ? null : await gradedCases(join(evalDir, 'last'))
  const iterName = await latestIteration(evalDir)
  const iteration = iterName ? { name: iterName, passRate: benchPassRate(await readBench(join(evalDir, iterName))) } : undefined

  const mine = o.history
    .filter((h) => h.skill === o.skill && h.source === o.source && (o.source === 'main' || h.workId === o.workId))
    .map(({ passRate, at, sha, label }) => ({ passRate, at, sha, label }))
  const trend = [...trendC, ...mine].sort((a, b) => (a.at || '').localeCompare(b.at || ''))
  if (!trend.length) {
    if (basePr != null) trend.push({ passRate: basePr, at: baseC?.at ?? '', sha: baseC?.sha, label: 'base' })
    if (lastPr != null) trend.push({ passRate: lastPr, at: lastC?.at ?? '', sha: lastC?.sha, label: 'last' })
  }

  return {
    skill: o.skill,
    evals: evalsOf(lastB).length || lastCases?.length || lastB?.evals_total || evalsOf(baseB).length || baseB?.evals_total || 0,
    base: basePr == null ? null : { passRate: basePr, at: baseC?.at ?? null, sha: baseC?.sha ?? null },
    last: lastPr == null ? null : { passRate: lastPr, at: lastC?.at ?? null, sha: lastC?.sha ?? null, source: o.source, ...(o.workId ? { workId: o.workId } : {}) },
    delta: basePr != null && lastPr != null ? Math.round((lastPr - basePr) * 1000) / 1000 : null,
    trend,
    failing: lastCases ? lastCases.filter((c) => c.passRate < 1).map((c) => c.name) : failingOf(lastB),
    ...(iteration ? { iteration } : {}),
    problems,
  }
}
