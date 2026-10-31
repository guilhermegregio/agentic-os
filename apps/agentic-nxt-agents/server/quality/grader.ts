// Adapter do grader por skill: monta uma iteração temporária em
// `DATA_DIR/quality/grading/<run>-<rand>/eval-1/{eval_metadata.json, with_skill/outputs/treino.md}`
// (nunca dentro do repo), roda `python3 skills/<skill>/scripts/grade_runs.py <iteração>
// with_skill` da versão certa do nxt-training-agents e lê o `grading.json`. O grader só
// escreve dentro da iteração; `PYTHONDONTWRITEBYTECODE` evita `__pycache__` no repo.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type Exec = (cmd: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }) => Promise<{ code: number; stdout: string; stderr: string }>

export const execCmd: Exec = (cmd, args, opts) =>
  new Promise((resolve) => {
    execFile(cmd, args, { cwd: opts.cwd, env: opts.env, timeout: opts.timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0
      resolve({ code, stdout: String(stdout), stderr: String(stderr || (err && code !== 0 ? err.message : '')) })
    })
  })

export type GraderExpectation = { text: string; passed: boolean; evidence: string }
export type GradeResult = { expectations: GraderExpectation[]; passRate: number; script: string }

export const graderScript = (agentsRoot: string, skill: string) => join(agentsRoot, 'skills', skill, 'scripts', 'grade_runs.py')

/** Ambiente dos subprocessos: sem bytecode no repo e temporários dentro do DATA_DIR. */
export const quietEnv = (dataDir: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...base,
  PYTHONDONTWRITEBYTECODE: '1',
  TMPDIR: join(dataDir, 'quality', 'tmp'),
  NO_COLOR: '1',
})

export async function gradeMarkdown(o: {
  dataDir: string
  agentsRoot: string
  skill: string
  runId: string
  markdown: string
  inputs: Record<string, unknown>
  exec?: Exec
  timeoutMs?: number
}): Promise<GradeResult> {
  const script = graderScript(o.agentsRoot, o.skill)
  if (!existsSync(script)) throw new Error(`grader não encontrado: ${script}`)
  const iter = join(o.dataDir, 'quality', 'grading', `${o.runId}-${randomBytes(3).toString('hex')}`)
  const runDir = join(iter, 'eval-1', 'with_skill')
  await mkdir(join(runDir, 'outputs'), { recursive: true })
  await mkdir(join(o.dataDir, 'quality', 'tmp'), { recursive: true })
  try {
    await writeFile(join(iter, 'eval-1', 'eval_metadata.json'), JSON.stringify({ eval_id: 1, eval_name: o.runId, inputs: o.inputs }, null, 2))
    await writeFile(join(runDir, 'outputs', 'treino.md'), o.markdown)
    const res = await (o.exec ?? execCmd)('python3', [script, iter, 'with_skill'], { cwd: join(o.agentsRoot, 'skills', o.skill), env: quietEnv(o.dataDir), timeoutMs: o.timeoutMs ?? 60_000 })
    const raw = await readFile(join(runDir, 'grading.json'), 'utf8').catch(() => null)
    if (res.code !== 0 || !raw) throw new Error(`grade_runs.py saiu com ${res.code}: ${(res.stderr || res.stdout).trim().split('\n').slice(-3).join(' · ') || 'sem saída'}`)
    const g = JSON.parse(raw) as { expectations?: GraderExpectation[]; summary?: { pass_rate?: number } }
    const expectations = (g.expectations ?? []).map((e) => ({ text: String(e.text), passed: !!e.passed, evidence: String(e.evidence ?? '') }))
    const passRate = typeof g.summary?.pass_rate === 'number' ? g.summary.pass_rate : expectations.length ? expectations.filter((e) => e.passed).length / expectations.length : 0
    return { expectations, passRate, script }
  } finally {
    await rm(iter, { recursive: true, force: true })
  }
}
