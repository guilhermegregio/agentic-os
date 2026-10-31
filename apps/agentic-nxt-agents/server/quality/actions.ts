// Botões da Qualidade como processos gerenciados (`procs` do devtools, com log):
//
//   eval      grade_runs.py da skill. Main: copia a iteração mais nova (ou o `last`)
//             para `DATA_DIR/quality/evals/` e corrige lá — o repo não é tocado.
//             Trabalho: corrige a `iteration-N` mais nova no worktree (ou cria uma a
//             partir do `last`; `iteration-*` é gitignored).
//   snapshot  scripts/eval-snapshot.sh (iteração → last): escreve arquivo versionado,
//             só no worktree de um trabalho.
//   review    Trabalho: scripts/eval-review.sh (review.html versionado). Main: o mesmo
//             generate_review.py com a saída em `DATA_DIR/quality/reviews/`.
//   promote   scripts/eval-promote.sh <skill> last: só no worktree e só com
//             `confirm` igual ao nome da skill — sem isso nada roda.
//   verify    `pnpm verify` do pacote em nxtapp-vps/packages (só lê o repo; os
//             temporários vão para `DATA_DIR/quality/tmp`).
import { existsSync, statSync } from 'node:fs'
import { cp, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Roots } from '@agentic-os/nxt-domain'
import { graderScript } from './grader.js'
import { newId, verifyKey, type QualityStore } from './store.js'
import { benchPassRate, latestIteration, listSkills, readBench } from './suites.js'
import { QualityError, type QualityAction, type QualityJob, type VerifyResult } from './types.js'
import { rootsOfWork, type FeatureGet } from './validation.js'

/** O pedaço de `procs` (devtools) que a qualidade usa. */
export interface ProcsLike {
  start(input: { project: string; cwd: string; cmd: string; mode: 'run'; label: string }): Promise<{ id: string }>
  get(id: string, lines?: number): Promise<{ status: string; exitCode: number | null; log: string[] } | null>
}

export type ActionDeps = { store: QualityStore; procs: ProcsLike; dataDir: string; main: Roots; get: FeatureGet; pollMs?: number }

export type ActionRequest = { action: QualityAction; subject: string; workId?: string; confirm?: string }

const NAME_RE = /^[a-z0-9][\w.-]{0,80}$/
const ENDED = new Set(['exited', 'killed', 'down'])
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

const envPrefix = (dataDir: string) => `PYTHONDONTWRITEBYTECODE=1 TMPDIR=${shq(join(dataDir, 'quality', 'tmp'))} NO_COLOR=1`

/** Só o worktree de um trabalho pode receber escrita em arquivo versionado. */
const WRITES_VERSIONED: Record<QualityAction, boolean> = { eval: false, snapshot: true, review: false, promote: true, verify: false }

type Plan = { project: string; cwd: string; cmd: string; output?: string }

export class QualityActions {
  private timers = new Map<string, NodeJS.Timeout>()

  constructor(private d: ActionDeps) {}

  /** Versão do pedido: main (só leitura) ou o worktree do trabalho em cada repo. */
  private async where(workId: string | undefined) {
    const { roots, overridden } = await rootsOfWork(workId, this.d.main, this.d.get)
    return { roots, kind: (workId ? 'worktree' : 'main') as 'main' | 'worktree', hasAgents: overridden.includes('agents'), hasMastra: overridden.includes('mastra') }
  }

  async start(req: ActionRequest): Promise<QualityJob> {
    const { action, subject, workId } = req
    if (!['eval', 'snapshot', 'review', 'promote', 'verify'].includes(action)) throw new QualityError(`ação desconhecida: ${String(action)}`, 400)
    if (typeof subject !== 'string' || !NAME_RE.test(subject)) throw new QualityError(action === 'verify' ? 'script obrigatório' : 'skill obrigatória', 400)
    // promover: a confirmação vem antes de qualquer outra coisa — sem ela, nada roda
    if (action === 'promote' && req.confirm !== subject)
      throw new QualityError(`promover ${subject} exige confirmação explícita: envie { confirm: "${subject}" } (o last vira a nova base)`, 409)
    if (WRITES_VERSIONED[action] && !workId) throw new QualityError(`${action} escreve em arquivo versionado do nxt-training-agents: só no worktree de um trabalho (escolha um trabalho)`, 409)

    const w = await this.where(workId)
    if (action !== 'verify' && w.kind === 'worktree' && !w.hasAgents)
      throw new QualityError(`o trabalho ${workId} não tem worktree do nxt-training-agents — prepare o trabalho nesse repo antes de rodar ${action}`, 409)
    if (action === 'verify' && w.kind === 'worktree' && !w.hasMastra)
      throw new QualityError(`o trabalho ${workId} não tem worktree do nxtapp-vps — o verify rodaria na main; escolha "no ar (main)"`, 409)

    const running = (await this.d.store.listJobs()).find((j) => j.status === 'running' && j.action === action && j.subject === subject && j.workId === workId)
    if (running) return this.refresh(running)

    const plan = action === 'verify' ? await this.planVerify(subject, w.roots) : await this.planSkill(action, subject, w.roots, w.kind)
    const job: QualityJob = {
      id: newId('qjob'),
      action,
      subject,
      source: w.kind,
      ...(workId ? { workId } : {}),
      cwd: plan.cwd,
      cmd: plan.cmd,
      procId: null,
      status: 'running',
      exitCode: null,
      startedAt: new Date().toISOString(),
      ...(plan.output ? { output: plan.output } : {}),
    }
    try {
      const p = await this.d.procs.start({ project: plan.project, cwd: plan.cwd, cmd: plan.cmd, mode: 'run', label: `qualidade ${action} ${subject}${workId ? ` (${workId})` : ''}` })
      job.procId = p.id
    } catch (e) {
      job.status = 'failed'
      job.endedAt = new Date().toISOString()
      job.summary = `não iniciou: ${e instanceof Error ? e.message : String(e)}`
    }
    await this.d.store.saveJob(job)
    if (job.status === 'failed') await this.finalize(job, [])
    else this.watch(job.id)
    return job
  }

  private async planSkill(action: QualityAction, skill: string, roots: Roots, kind: 'main' | 'worktree'): Promise<Plan> {
    const agents = roots.agents
    if (!(await listSkills(agents)).includes(skill)) throw new QualityError(`skill ${skill} não tem evaluations/ em ${agents}`, 404)
    const evalDir = join(agents, 'evaluations', skill)
    const base: Plan = { project: 'nxt-training-agents', cwd: agents, cmd: '' }
    switch (action) {
      case 'eval': {
        const grader = graderScript(agents, skill)
        if (!existsSync(grader)) throw new QualityError(`skill ${skill} sem scripts/grade_runs.py`, 422)
        const iter = await latestIteration(evalDir)
        let target: string
        if (kind === 'main') {
          const src = iter ? join(evalDir, iter) : join(evalDir, 'last')
          if (!existsSync(src)) throw new QualityError(`${skill}: nem iteration-N nem last para corrigir`, 422)
          target = join(this.d.dataDir, 'quality', 'evals', `${skill}-${Date.now().toString(36)}`)
          await mkdir(join(this.d.dataDir, 'quality', 'evals'), { recursive: true })
          await cp(src, target, { recursive: true })
        } else if (iter) target = join(evalDir, iter)
        else {
          if (!existsSync(join(evalDir, 'last'))) throw new QualityError(`${skill}: sem iteration-N nem last no worktree`, 422)
          target = join(evalDir, 'iteration-1')
          await cp(join(evalDir, 'last'), target, { recursive: true })
        }
        return { ...base, cwd: join(agents, 'skills', skill), cmd: `${envPrefix(this.d.dataDir)} python3 ${shq(grader)} ${shq(target)} with_skill`, output: target }
      }
      case 'snapshot':
        return { ...base, cmd: `${envPrefix(this.d.dataDir)} scripts/eval-snapshot.sh ${shq(skill)}`, output: join(evalDir, 'last') }
      case 'promote':
        if (!existsSync(join(evalDir, 'last'))) throw new QualityError(`${skill}: sem last para promover`, 422)
        return { ...base, cmd: `${envPrefix(this.d.dataDir)} scripts/eval-promote.sh ${shq(skill)} last`, output: join(evalDir, 'base') }
      case 'review': {
        if (!existsSync(join(evalDir, 'last')) || !existsSync(join(evalDir, 'base'))) throw new QualityError(`${skill}: review precisa de base e last`, 422)
        if (kind === 'worktree') return { ...base, cmd: `${envPrefix(this.d.dataDir)} scripts/eval-review.sh ${shq(skill)}`, output: join(evalDir, 'review.html') }
        const gen = [join(agents, '.agents/skills/skill-creator/eval-viewer/generate_review.py'), join(agents, '.claude/skills/skill-creator/eval-viewer/generate_review.py')].find(existsSync)
        if (!gen) throw new QualityError('generate_review.py (skill-creator) não encontrado no nxt-training-agents', 422)
        const out = join(this.d.dataDir, 'quality', 'reviews', `${skill}-main.html`)
        await mkdir(join(this.d.dataDir, 'quality', 'reviews'), { recursive: true })
        const last = join(evalDir, 'last')
        return {
          ...base,
          cmd: `${envPrefix(this.d.dataDir)} python3 ${shq(gen)} ${shq(last)} --skill-name ${shq(skill)} --benchmark ${shq(join(last, 'benchmark.json'))} --previous-workspace ${shq(join(evalDir, 'base'))} --static ${shq(out)}`,
          output: out,
        }
      }
      default:
        throw new QualityError(`ação desconhecida: ${action}`, 400)
    }
  }

  private async planVerify(script: string, roots: Roots): Promise<Plan> {
    const dir = join(roots.mastra, 'packages', script)
    const pkg = await readFile(join(dir, 'package.json'), 'utf8').then((s) => JSON.parse(s) as { scripts?: Record<string, string> }).catch(() => null)
    if (!pkg) throw new QualityError(`pacote ${script} não existe em ${join(roots.mastra, 'packages')}`, 404)
    if (!pkg.scripts?.verify) throw new QualityError(`${script} não tem script "verify" no package.json`, 422)
    return { project: 'nxtapp-vps', cwd: dir, cmd: `${envPrefix(this.d.dataDir)} pnpm verify` }
  }

  private watch(id: string) {
    if (this.timers.has(id)) return
    const t = setInterval(() => {
      void this.d.store.getJob(id).then(async (j) => {
        if (!j || j.status !== 'running') return this.unwatch(id)
        const r = await this.refresh(j)
        if (r.status !== 'running') this.unwatch(id)
      })
    }, this.d.pollMs ?? 1000)
    t.unref()
    this.timers.set(id, t)
  }

  private unwatch(id: string) {
    clearInterval(this.timers.get(id))
    this.timers.delete(id)
  }

  /** Atualiza o job pelo processo; terminou → resultado gravado (histórico, verify). */
  async refresh(job: QualityJob): Promise<QualityJob> {
    if (job.status !== 'running' || !job.procId) return job
    const p = await this.d.procs.get(job.procId, 200).catch(() => null)
    if (p && !ENDED.has(String(p.status))) return { ...job, log: p.log.slice(-40) }
    job.exitCode = p?.exitCode ?? null
    job.endedAt = new Date().toISOString()
    // o procs às vezes registra o fim sem código: vale o artefato escrito depois do início
    const fresh = job.exitCode == null && !!job.output && artifactSince(job.action === 'eval' ? join(job.output, 'benchmark.json') : job.output, job.startedAt)
    job.status = job.exitCode === 0 || fresh || (job.exitCode == null && job.action === 'verify' && (p?.log ?? []).some((l) => l.includes('TUDO VERDE'))) ? 'ok' : 'failed'
    if (!p) job.summary = 'processo sumiu (server reiniciou?)'
    await this.finalize(job, p?.log ?? [])
    return job
  }

  private async finalize(job: QualityJob, log: string[]) {
    job.log = log.slice(-40)
    const lastLine = [...log].reverse().find((l) => l.trim() && !/ELIFECYCLE|^\[WARN\]|^\s*$/.test(l))?.trim()
    if (job.action === 'eval' && job.output && job.status === 'ok') {
      const pr = benchPassRate(await readBench(job.output))
      if (pr != null) {
        job.passRate = pr
        job.summary = `pass-rate ${Math.round(pr * 100)}% (${job.output.split('/').at(-1)})`
        await this.d.store.addHistory({ skill: job.subject, passRate: pr, at: job.endedAt!, label: `eval ${job.source === 'worktree' ? job.workId : 'main'}`, source: job.source, ...(job.workId ? { workId: job.workId } : {}) })
      } else job.summary = 'grader rodou mas não gerou benchmark.json'
    } else if (job.action === 'verify') {
      const v = verifyResult(job, log)
      job.summary = `${v.status}${v.total ? ` ${v.passed}/${v.total}` : ''}: ${v.note}`
      await this.d.store.saveVerify(verifyKey(job.subject, job.workId), v)
    } else if (job.action === 'review' && job.status === 'ok') job.summary = 'review gerado (base × último)'
    else if (!job.summary) job.summary = job.status === 'ok' ? (lastLine ?? 'ok') : `saiu com ${job.exitCode ?? '?'}: ${lastLine ?? 'sem saída'}`
    await this.d.store.saveJob(job)
  }
}

function artifactSince(file: string, startedAt: string): boolean {
  try {
    return statSync(file).mtimeMs >= Date.parse(startedAt) - 1000
  } catch {
    return false
  }
}

/** Resultado do `pnpm verify` pelo log: `=== Grader: X/Y` e o código de saída. */
export function verifyResult(job: QualityJob, log: string[]): VerifyResult {
  const text = log.join('\n')
  const m = /=== Grader: (\d+)\/(\d+)/.exec(text)
  const passed = m ? Number(m[1]) : 0
  const total = m ? Number(m[2]) : 0
  const meaningful = log.map((l) => l.trim()).filter((l) => l && !/ELIFECYCLE|^\[WARN\]|^\$ |^\(cwd:/.test(l))
  const broke = /grader falhou|Error:|ENOENT|can't open file|not found/i.test(text) && !m
  const status: VerifyResult['status'] = job.status === 'ok' ? 'pass' : broke || !m ? 'error' : 'fail'
  // a causa concreta (arquivo que falta, exceção) antes do "falhou:" genérico
  const cause = meaningful.find((l) => /enoent|can't open|cannot find|not found|error:/i.test(l)) ?? meaningful.find((l) => /falhou|error/i.test(l))
  const reason = status === 'pass' ? (meaningful.at(-1) ?? 'ok') : (cause ?? meaningful.at(-1) ?? job.summary ?? `saiu com ${job.exitCode ?? '?'}`)
  const durationMs = job.endedAt ? Date.parse(job.endedAt) - Date.parse(job.startedAt) : 0
  return {
    script: job.subject,
    status,
    passed,
    total,
    durationMs,
    at: job.endedAt ?? null,
    note: reason.slice(0, 300),
    source: job.source,
    ...(job.workId ? { workId: job.workId } : {}),
    jobId: job.id,
  }
}
