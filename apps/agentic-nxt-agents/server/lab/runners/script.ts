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
import type { ScriptJob, ScriptOutput } from './script-worker.js'

const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli')
const WORKER = fileURLToPath(new URL('./script-worker.ts', import.meta.url))
export const SCRIPT_TIMEOUT_MS = 60_000

/** Roda o worker e devolve o JSON do stdout; rejeita com o stderr legível. */
export function runScriptWorker(job: ScriptJob, cwd: string, timeoutMs = SCRIPT_TIMEOUT_MS): Promise<ScriptOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, WORKER], { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`${job.pkg}: passou de ${timeoutMs / 1000}s`))
    }, timeoutMs)
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (err += c))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`${job.pkg}: ${err.trim().split('\n').slice(-6).join('\n') || `saiu com código ${code}`}`))
      try {
        resolve(JSON.parse(out) as ScriptOutput)
      } catch {
        reject(new Error(`${job.pkg}: saída inválida do gerador`))
      }
    })
    child.stdin.end(JSON.stringify(job))
  })
}

export const generateWithScript: Runner = async (input, target, roots) => {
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
    },
    cwd,
  )
  return { markdown: out.markdown, json: out.json, seed: out.seed, costUsd: 0, warnings: out.warnings }
}
