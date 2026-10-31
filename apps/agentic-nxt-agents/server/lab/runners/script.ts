// Runner do gerador determinístico: um subprocesso `tsx` por geração, com cwd no
// pacote do script (`<nxtapp-vps>/packages/<pkg>`, da main ou do worktree). Nada do
// código NXT é importado no processo do server.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scriptFamily } from '../targets.js'
import { LabError, type Runner } from '../types.js'
import type { PlanJob, ScriptJob, ScriptOutput, ScriptPlan } from './script-worker.js'

const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli')
const WORKER = fileURLToPath(new URL('./script-worker.ts', import.meta.url))
export const SCRIPT_TIMEOUT_MS = 60_000

/** Roda o worker e devolve o JSON do stdout; rejeita com o stderr legível. */
export function runScriptWorker(job: ScriptJob, cwd: string, timeoutMs?: number): Promise<ScriptOutput>
export function runScriptWorker(job: PlanJob, cwd: string, timeoutMs?: number): Promise<ScriptPlan>
export function runScriptWorker(job: ScriptJob | PlanJob, cwd: string, timeoutMs = SCRIPT_TIMEOUT_MS): Promise<ScriptOutput | ScriptPlan> {
  const label = job.pkg ?? `plano ${job.family}`
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, WORKER], { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`${label}: passou de ${timeoutMs / 1000}s`))
    }, timeoutMs)
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (err += c))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`${label}: ${err.trim().split('\n').slice(-6).join('\n') || `saiu com código ${code}`}`))
      try {
        resolve(JSON.parse(out) as ScriptOutput | ScriptPlan)
      } catch {
        reject(new Error(`${label}: saída inválida do gerador`))
      }
    })
    child.stdin.end(JSON.stringify(job))
  })
}

/** Limites da regra repassados ao worker (o Lab já validou; o worker não ajusta nada). */
export type ScriptLimits = ScriptJob['limits']

export const generateWithScript: Runner = async (input, target, roots, limits?: ScriptLimits) => {
  const family = scriptFamily(target.id)
  if (!family) throw new LabError(`${target.id} não é um gerador de treino`, 400)
  const cwd = join(roots.mastra, 'packages', target.id)
  if (!existsSync(join(cwd, 'src', 'generate.ts'))) throw new LabError(`${target.id}: src/generate.ts não existe em ${roots.mastra}`, 422)
  const out = await runScriptWorker(
    {
      mastraRoot: roots.mastra,
      pkg: target.id,
      family,
      input: {
        anamnese: input.anamnese,
        semana: input.semana,
        seed: input.seed,
        userId: input.userId,
        includeWarmup: target.addons && input.includeWarmup,
        includeMobility: target.addons && input.includeMobility,
        mobilityMinutes: input.mobilityMinutes,
      },
      ...(input.today ? { today: input.today } : {}),
      ...(limits ? { limits } : {}),
    },
    cwd,
  )
  return { markdown: out.markdown, json: out.json, seed: out.seed, costUsd: 0, warnings: out.warnings }
}

/**
 * O que o gerador calcula para as respostas (nível, dias, duração, semanas e fases), pelo
 * código do próprio repo da versão. Roda no pacote do script (ou na raiz do nxtapp-vps).
 */
export async function planWithScript(job: Omit<PlanJob, 'op'>): Promise<ScriptPlan> {
  const cwd = job.pkg && existsSync(join(job.mastraRoot, 'packages', job.pkg)) ? join(job.mastraRoot, 'packages', job.pkg) : job.mastraRoot
  return runScriptWorker({ ...job, op: 'plan' }, cwd)
}
