import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AuditInput } from '@agentic-os/access'
import { PRODUCTS, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { git } from '../works/git.js'
import type { WorkDetail, WorkRecord } from '../works/types.js'
import { AGENTS_SYNC_NOTICE, fill, REPO_LABEL, REPO_ORDER, show, type Cmd, type Recipe, type RecipeSource, type Vars } from './recipes.js'

/**
 * Publicar: executa as receitas (`recipes.ts`) passo a passo, sem shell, com log ao vivo,
 * parando no primeiro erro. Uma publicação (ou rollback) por vez no servidor inteiro.
 * Cada passo e o fim entram na auditoria, com quem, de onde e o tempo.
 */

// --- execução de um argv --------------------------------------------------------------

export interface ExecInput {
  argv: string[]
  cwd: string
  timeoutMs: number
  onOutput?: (chunk: string) => void
}
export interface ExecResult {
  code: number | null
  output: string
  timedOut?: boolean
  error?: string
}
export type Exec = (i: ExecInput) => Promise<ExecResult>

const MAX_OUTPUT = 64 * 1024

/** `spawn` sem shell (argv direto), grupo próprio para o timeout matar os filhos também. */
export const spawnExec: Exec = ({ argv, cwd, timeoutMs, onOutput }) =>
  new Promise((resolve) => {
    let output = ''
    let timedOut = false
    let settled = false
    const done = (r: ExecResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(r)
    }
    const child = spawn(argv[0], argv.slice(1), {
      cwd,
      shell: false,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0' },
    })
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM')
      } catch {
        /* já saiu */
      }
    }, timeoutMs)
    const on = (b: Buffer) => {
      const t = b.toString('utf8')
      output = (output + t).slice(-MAX_OUTPUT)
      onOutput?.(t)
    }
    child.stdout?.on('data', on)
    child.stderr?.on('data', on)
    child.on('error', (e) => done({ code: null, output, error: e.message }))
    child.on('close', (code) => done({ code, output, ...(timedOut ? { timedOut } : {}) }))
  })

// --- julgamento do resultado ------------------------------------------------------------

const firstWord = (s: string) => s.trim().split(/\s+/)[0] ?? ''

/** O passo deu certo? (código 0 e o `expect` da receita). `value` = valor anotado. */
export async function judge(cmd: Cmd, r: ExecResult, cwd: string, exec: Exec): Promise<{ ok: boolean; why?: string; value?: string }> {
  if (r.error) return { ok: false, why: `não consegui rodar ${cmd.argv[0]}: ${r.error}` }
  if (r.timedOut) return { ok: false, why: 'passou do tempo limite' }
  if (r.code !== 0) return { ok: false, why: `saiu com código ${r.code}` }
  const e = cmd.expect ?? { kind: 'exit0' }
  if (e.kind === 'exit0') return { ok: true }
  if (e.kind === 'cleanMain') {
    const lines = r.output.split('\n').filter((l) => l.trim())
    if (!/^## main(\.\.\.|\s|$)/.test(lines[0] ?? '')) return { ok: false, why: `o checkout não está na main (${(lines[0] ?? '?').replace(/^## /, '')})` }
    if (lines.length > 1) return { ok: false, why: `a main tem ${lines.length - 1} mudança(s) local(is) não commitada(s)` }
    return { ok: true }
  }
  if (e.kind === 'sameAs') {
    const other = await exec({ argv: e.argv, cwd, timeoutMs: 15_000 })
    const a = firstWord(r.output)
    const b = firstWord(other.output)
    if (other.code !== 0 || !a || !b) return { ok: false, why: 'não consegui comparar com a origin' }
    return a === b ? { ok: true, value: a } : { ok: false, why: `a main local (${b.slice(0, 7)}) está diferente da origin/main (${a.slice(0, 7)})` }
  }
  const m = new RegExp(e.pattern, 'm').exec(r.output.trim())
  return m?.[1] ? { ok: true, value: m[1] } : { ok: false, why: 'não achei o valor esperado na saída' }
}

// --- tipos do que a API devolve ------------------------------------------------------------

export type StepState = 'pending' | 'running' | 'ok' | 'failed' | 'skipped'

export interface StepView {
  /** `<receita>:<passo>` (único no run). */
  key: string
  recipe: string
  id: string
  label: string
  argv: string[]
  /** Onde roda (caminho absoluto da main do repo). */
  cwd: string
  prod?: boolean
}

export interface RecipeView {
  id: string
  label: string
  repo: RepoKey
  repoLabel: string
  target: string
  note?: string
  hasRollback: boolean
  steps: StepView[]
  rollback?: StepView[]
}

export interface RunStep extends StepView {
  state: StepState
  exitCode?: number | null
  why?: string
  /** Fim da saída (para a tela mostrar o passo que falhou). */
  output?: string
  ms?: number
}

export interface LogEvent {
  seq: number
  at: string
  kind: 'start' | 'recipe' | 'cmd' | 'out' | 'ok' | 'fail' | 'skip' | 'warn' | 'end'
  text: string
  step?: string
}

export interface Who {
  id: string | null
  name: string | null
  role?: string | null
  from?: { ip?: string; device?: string } | null
}

export interface PublishRun {
  id: string
  kind: 'publish' | 'rollback'
  workId: string
  product: string
  state: 'running' | 'done' | 'failed'
  by: Who
  startedAt: string
  endedAt?: string
  totalMs?: number
  vars: Vars
  /** Receitas como estavam na hora (o rollback e a nova tentativa usam estas). */
  recipes: Recipe[]
  steps: RunStep[]
  failedStep?: string
  /** Só no publish: já foi desfeito por um rollback que deu certo. */
  rolledBack?: boolean
  /** Só no rollback: o publish que ele desfez. */
  of?: string
  events: LogEvent[]
}

export type RunView = Omit<PublishRun, 'recipes' | 'events'> & { rollbackAvailable: boolean; manualUndo: string[] }

export interface PlanView {
  workId: string
  product: string
  productName: string
  branch: string
  step: number
  /** Em "Pronto p/ produção" (dá para rodar o dry-run e publicar). */
  ready: boolean
  /** `NXTAG_DEPLOY=1` neste servidor. */
  enabled: boolean
  recipes: RecipeView[]
  /** Receitas sem rollback (desfazer será manual). */
  noRollback: string[]
  /** Publicação em andamento no servidor (de qualquer trabalho). */
  busy: { workId: string; kind: PublishRun['kind'] } | null
  /** Último run deste trabalho (publish ou rollback). */
  last: RunView | null
  /** Último publish deste trabalho. */
  lastPublish: RunView | null
  /** Trabalho toca nxt-training-agents: aviso fixo de sincronização no nxtapp-vps depois de publicar. */
  syncNotice?: string
}

export interface CheckResult extends StepView {
  ok: boolean
  why?: string
  value?: string
  output: string
  ms: number
}

export interface DryRunView {
  workId: string
  productName: string
  ok: boolean
  recipes: RecipeView[]
  checks: CheckResult[]
  noRollback: string[]
  tag?: string
}

export class DeployError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 500,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

export const DISABLED = 'publicar está desligado neste servidor'

// --- serviço ---------------------------------------------------------------------------------

/** O que o Publicar usa dos Trabalhos. */
export interface WorksPort {
  detail(id: string): Promise<WorkDetail>
  get(id: string): Promise<WorkRecord>
  markPublished(id: string): Promise<unknown>
  unpublish(id: string): Promise<unknown>
}

export interface DeployDeps {
  works: WorksPort
  /** Main dos repos NXT (onde a receita roda). */
  roots: Roots
  /** Receitas do trabalho (as reais no boot; falsas nos testes). */
  recipes: RecipeSource
  exec?: Exec
  /** `NXTAG_DEPLOY=1`. */
  enabled: () => boolean
  /** Onde fica o último run de cada trabalho (`DATA_DIR/deploy/runs.json`). */
  dataDir: string
  audit?: (e: AuditInput) => void
  /** Arquivos que a branch muda em relação à main (default: `git diff --name-only main...<branch>`). */
  changedFiles?: (repoPath: string, branch: string) => Promise<string[]>
}

const KEEP_RUNS = 5
const KEEP_EVENTS = 4000
const OUTPUT_TAIL = 4000

const productName = (p: string) => (PRODUCTS as Record<string, { name: string } | undefined>)[p]?.name ?? p

/** Argv para o log (só exibição; quem roda é o `spawn` sem shell). */
export const printable = (argv: string[]) =>
  argv.map((a) => (/^[\w./:=@%+,-]+$/.test(a) ? a : /^[^"$`\\]*$/.test(a) ? `"${a}"` : `'${a.replaceAll("'", "'\\''")}'`)).join(' ')

const defaultChangedFiles = async (repo: string, branch: string) =>
  (await git(repo, ['diff', '--name-only', `main...${branch}`]).catch(() => ''))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

export class DeployService {
  /** A publicação (ou rollback) em andamento no servidor — a trava "uma por vez". */
  private current: PublishRun | null = null
  private runs = new Map<string, PublishRun[]>()
  private listeners = new Map<string, Set<(e: LogEvent) => void>>()
  private exec: Exec
  private file: string

  constructor(private d: DeployDeps) {
    this.exec = d.exec ?? spawnExec
    this.file = join(d.dataDir, 'deploy', 'runs.json')
    this.load()
  }

  // --- leitura ------------------------------------------------------------------------------

  status() {
    return { enabled: this.d.enabled(), busy: this.current ? { workId: this.current.workId, kind: this.current.kind } : null }
  }

  async plan(id: string): Promise<PlanView> {
    const [d, w] = await Promise.all([this.d.works.detail(id), this.d.works.get(id)])
    const recipes = await this.recipesOf(w)
    const last = this.runsOf(id).at(-1) ?? null
    const lastPublish = this.lastPublish(id)
    return {
      workId: id,
      product: d.product,
      productName: productName(d.product),
      branch: w.branch,
      step: d.step,
      ready: d.step === 6,
      enabled: this.d.enabled(),
      recipes: recipes.map((r) => this.view(r, { branch: w.branch, tag: lastPublish?.vars.tag })),
      noRollback: recipes.filter((r) => !r.rollback?.length).map((r) => r.label),
      busy: this.status().busy,
      last: last ? this.runView(last) : null,
      lastPublish: lastPublish ? this.runView(lastPublish) : null,
      ...(recipes.some((r) => r.repo === 'agents') ? { syncNotice: AGENTS_SYNC_NOTICE } : {}),
    }
  }

  /** Último run (o em andamento, se for deste trabalho) — para o SSE. */
  runFor(id: string): PublishRun | undefined {
    if (this.current?.workId === id) return this.current
    return this.runsOf(id).at(-1)
  }

  subscribe(runId: string, fn: (e: LogEvent) => void): () => void {
    let set = this.listeners.get(runId)
    if (!set) this.listeners.set(runId, (set = new Set()))
    set.add(fn)
    return () => void set.delete(fn)
  }

  // --- dry-run ---------------------------------------------------------------------------------

  /** Os comandos exatos, onde rodam e as checagens. Só leitura: não altera repo, servidor nem banco. */
  async dryRun(id: string): Promise<DryRunView> {
    if (!this.d.enabled()) throw new DeployError(403, DISABLED)
    const { d, w } = await this.ready(id)
    const recipes = await this.recipesOf(w)
    const vars: Vars = { branch: w.branch }
    const checks: CheckResult[] = []
    const seen = new Set<string>()
    for (const r of recipes) {
      for (const c of r.dryRunChecks) {
        const cwd = this.d.roots[r.repo]
        const key = `${r.repo}|${c.argv.join('\0')}`
        if (seen.has(key)) continue
        seen.add(key)
        const t0 = Date.now()
        const base = this.stepView(r, c, vars)
        let res: { ok: boolean; why?: string; value?: string } = { ok: false }
        let output = ''
        try {
          const out = await this.exec({ argv: fill(c.argv, vars), cwd, timeoutMs: c.timeoutMs ?? 20_000 })
          output = out.output
          res = await judge(c, out, cwd, this.exec)
        } catch (e) {
          res = { ok: false, why: e instanceof Error ? e.message : String(e) }
        }
        if (res.value && c.expect?.kind === 'capture') vars.tag = res.value
        checks.push({ ...base, ok: res.ok, ...(res.why ? { why: res.why } : {}), ...(res.value ? { value: res.value } : {}), output: output.slice(-OUTPUT_TAIL), ms: Date.now() - t0 })
      }
    }
    return {
      workId: id,
      productName: productName(d.product),
      ok: checks.every((c) => c.ok),
      recipes: recipes.map((r) => this.view(r, vars)),
      checks,
      noRollback: recipes.filter((r) => !r.rollback?.length).map((r) => r.label),
      ...(vars.tag ? { tag: vars.tag } : {}),
    }
  }

  // --- publicar -------------------------------------------------------------------------------

  /** Começa a publicação (devolve na hora; o log vem pelo SSE). */
  async run(id: string, confirm: unknown, by: Who): Promise<RunView> {
    if (!this.d.enabled()) throw new DeployError(403, DISABLED)
    const { d, w } = await this.ready(id)
    const name = productName(d.product)
    if (typeof confirm !== 'string' || confirm.trim() !== name) throw new DeployError(400, `confirmação errada: digite exatamente o nome do produto (${name})`, { requiresConfirmation: name })
    const recipes = await this.recipesOf(w)
    if (!recipes.length) throw new DeployError(409, 'nada para publicar: o trabalho não tem repo com receita')
    this.lock(id)
    const run = this.newRun('publish', id, d.product, by, { branch: w.branch }, recipes, recipes)
    void this.execute(run, async () => {
      await this.d.works.markPublished(id)
      this.emit(run, 'end', `✓ ${name} está no ar — ${id} passou para "No ar"`)
    })
    return this.runView(run)
  }

  /** Desfaz: roda os rollbacks das receitas que chegaram a rodar, na ordem inversa dos repos. */
  async rollback(id: string, by: Who): Promise<RunView> {
    if (!this.d.enabled()) throw new DeployError(403, DISABLED)
    const pub = this.lastPublish(id)
    if (!pub || pub.state === 'running') throw new DeployError(409, 'não há publicação deste trabalho para desfazer')
    if (pub.rolledBack) throw new DeployError(409, 'esta publicação já foi desfeita')
    const reached = this.reached(pub)
    if (!reached.some((r) => r.rollback?.length)) throw new DeployError(409, `sem rollback: desfazer é manual (${reached.map((r) => r.label).join(', ') || 'nada rodou em produção'})`)
    const d = await this.d.works.detail(id)
    this.lock(id)
    const order = [...reached].reverse()
    const run = this.newRun('rollback', id, d.product, by, { ...pub.vars }, pub.recipes, order, pub.id)
    for (const r of order.filter((x) => !x.rollback?.length)) this.emit(run, 'warn', `⚠ ${r.label}: sem rollback — desfazer à mão`)
    void this.execute(run, async () => {
      pub.rolledBack = true
      if (pub.state === 'done') await this.d.works.unpublish(id)
      this.emit(run, 'end', `↶ desfeito — ${id} volta para "Pronto p/ produção"`)
    })
    return this.runView(run)
  }

  // --- interno ---------------------------------------------------------------------------------

  /** Trabalho em "Pronto p/ produção"; senão "valide primeiro". */
  private async ready(id: string): Promise<{ d: WorkDetail; w: WorkRecord }> {
    const [d, w] = await Promise.all([this.d.works.detail(id), this.d.works.get(id)])
    if (d.step !== 6) throw new DeployError(409, `valide primeiro: o trabalho está em "${['Pedido', 'Plano', 'Alterando', 'Testando', 'Sua validação', 'Pronto p/ produção', 'No ar'][d.step - 1] ?? d.step}", não em "Pronto p/ produção"`, { step: d.step })
    return { d, w }
  }

  /** Sem `await` entre conferir e travar: duas chamadas juntas não passam as duas. */
  private lock(id: string) {
    if (this.current) {
      const what = this.current.kind === 'rollback' ? 'um rollback' : 'outra publicação'
      throw new DeployError(409, `${what} está em andamento (${this.current.workId}): espere terminar`, { busy: this.current.workId })
    }
    this.current = { workId: id } as PublishRun
  }

  private async recipesOf(w: WorkRecord): Promise<Recipe[]> {
    const repos = (w.ship?.merges.map((m) => m.repo) ?? w.repos).filter((r, i, a) => a.indexOf(r) === i)
    const changed = this.d.changedFiles ?? defaultChangedFiles
    const fresh = await this.d.recipes({ branch: w.branch, repos, changedFiles: (repo) => changed(this.d.roots[repo], w.branch) })
    // nova tentativa / depois de publicado: valem as receitas do último publish (depois do
    // merge o diff `main...<branch>` some); repo que ele não cobria entra pelo diff de agora
    const prev = this.lastPublish(w.id)?.recipes
    if (!prev?.length) return fresh
    const out = [...prev, ...fresh.filter((r) => !prev.some((p) => p.repo === r.repo))]
    return REPO_ORDER.flatMap((repo) => out.filter((r) => r.repo === repo))
  }

  private stepView(r: Recipe, c: Cmd, vars: Partial<Vars>): StepView {
    return { key: `${r.id}:${c.id}`, recipe: r.id, id: c.id, label: c.label, argv: show(c.argv, vars), cwd: this.d.roots[r.repo], ...(c.prod ? { prod: true } : {}) }
  }

  private view(r: Recipe, vars: Partial<Vars>): RecipeView {
    return {
      id: r.id,
      label: r.label,
      repo: r.repo,
      repoLabel: REPO_LABEL[r.repo],
      target: r.target,
      ...(r.note ? { note: r.note } : {}),
      hasRollback: !!r.rollback?.length,
      steps: r.steps.map((c) => this.stepView(r, c, vars)),
      ...(r.rollback?.length ? { rollback: r.rollback.map((c) => this.stepView(r, c, vars)) } : {}),
    }
  }

  /** Receitas que chegaram a rodar algum passo (num publish que falhou, até a que falhou). */
  private reached(pub: PublishRun): Recipe[] {
    const touched = new Set(pub.steps.filter((s) => s.state === 'ok' || s.state === 'failed').map((s) => s.recipe))
    return pub.recipes.filter((r) => touched.has(r.id))
  }

  private newRun(kind: PublishRun['kind'], workId: string, product: string, by: Who, vars: Vars, recipes: Recipe[], order: Recipe[], of?: string): PublishRun {
    const steps: RunStep[] = order.flatMap((r) => (kind === 'publish' ? r.steps : (r.rollback ?? [])).map((c) => ({ ...this.stepView(r, c, vars), state: 'pending' as const })))
    const run: PublishRun = { id: `pub-${randomUUID().slice(0, 8)}`, kind, workId, product, state: 'running', by, startedAt: new Date().toISOString(), vars, recipes, steps, events: [], ...(of ? { of } : {}) }
    this.current = run
    const list = this.runsOf(workId)
    list.push(run)
    this.runs.set(workId, list.slice(-KEEP_RUNS))
    this.emit(run, 'start', kind === 'publish' ? `publicando ${workId} (${productName(product)}) — por ${by.name ?? '?'}` : `desfazendo a publicação de ${workId} — por ${by.name ?? '?'}`)
    this.save()
    return run
  }

  private async execute(run: PublishRun, onDone: () => Promise<void>) {
    const t0 = Date.now()
    const cmdOf = (s: RunStep): { recipe: Recipe; cmd: Cmd } => {
      const recipe = run.recipes.find((r) => r.id === s.recipe)!
      const cmd = (run.kind === 'publish' ? recipe.steps : recipe.rollback ?? []).find((c) => c.id === s.id)!
      return { recipe, cmd }
    }
    let header = ''
    try {
      for (const s of run.steps) {
        const { recipe, cmd } = cmdOf(s)
        if (header !== recipe.id) {
          header = recipe.id
          this.emit(run, 'recipe', `── ${recipe.label} (${REPO_LABEL[recipe.repo]}) → ${recipe.target}`)
        }
        const t = Date.now()
        s.state = 'running'
        let res: { ok: boolean; why?: string; value?: string }
        let out: ExecResult = { code: null, output: '' }
        try {
          const argv = fill(cmd.argv, run.vars)
          s.argv = argv
          this.emit(run, 'cmd', `$ ${printable(argv)}`, s.key)
          out = await this.exec({ argv, cwd: this.d.roots[recipe.repo], timeoutMs: cmd.timeoutMs ?? 5 * 60_000, onOutput: (text) => this.emit(run, 'out', text, s.key) })
          res = await judge(cmd, out, this.d.roots[recipe.repo], this.exec)
        } catch (e) {
          res = { ok: false, why: e instanceof Error ? e.message : String(e) }
        }
        s.ms = Date.now() - t
        s.exitCode = out.code
        s.output = out.output.slice(-OUTPUT_TAIL)
        if (res.value && cmd.expect?.kind === 'capture') run.vars.tag = res.value
        if (res.ok) {
          s.state = 'ok'
          this.emit(run, 'ok', `✓ ${s.label}${res.value && cmd.expect?.kind === 'capture' ? `: ${res.value}` : ''}`, s.key)
        } else {
          s.state = 'failed'
          s.why = res.why
          run.failedStep = s.key
          this.emit(run, 'fail', `✗ ${s.label}: ${res.why ?? 'falhou'}`, s.key)
        }
        this.auditStep(run, s)
        this.save()
        if (!res.ok) break
      }
      for (const s of run.steps) if (s.state === 'pending') s.state = 'skipped'
      if (run.failedStep) {
        run.state = 'failed'
        const skipped = run.steps.filter((s) => s.state === 'skipped').length
        const rb = run.kind === 'publish' && this.reached(run).some((r) => r.rollback?.length)
        this.emit(run, 'end', `✗ parou em "${run.steps.find((s) => s.key === run.failedStep)?.label}"${skipped ? ` — ${skipped} passo(s) seguinte(s) não rodaram` : ''}. O trabalho continua em "Pronto p/ produção".${rb ? ' Dá para desfazer (rollback).' : ''}`)
      } else {
        await onDone()
        run.state = 'done'
      }
    } catch (e) {
      run.state = 'failed'
      this.emit(run, 'end', `✗ ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      run.endedAt = new Date().toISOString()
      run.totalMs = Date.now() - t0
      if (this.current === run) this.current = null
      this.auditEnd(run)
      this.save()
      this.listeners.delete(run.id)
    }
  }

  private emit(run: PublishRun, kind: LogEvent['kind'], text: string, step?: string) {
    const e: LogEvent = { seq: (run.events.at(-1)?.seq ?? 0) + 1, at: new Date().toISOString(), kind, text, ...(step ? { step } : {}) }
    run.events.push(e)
    if (run.events.length > KEEP_EVENTS) run.events.splice(0, run.events.length - KEEP_EVENTS)
    for (const fn of this.listeners.get(run.id) ?? []) fn(e)
  }

  private audit(run: PublishRun, action: string, ok: boolean, detail: Record<string, unknown>) {
    this.d.audit?.({ principalId: run.by.id, name: run.by.name, role: run.by.role ?? null, action, target: run.workId, from: run.by.from ?? null, ok, detail: { run: run.id, kind: run.kind, ...detail } })
  }

  private auditStep(run: PublishRun, s: RunStep) {
    this.audit(run, run.kind === 'publish' ? 'publicar: passo' : 'desfazer: passo', s.state === 'ok', { step: s.key, label: s.label, argv: s.argv, cwd: s.cwd, result: s.state, exitCode: s.exitCode ?? null, ms: s.ms, ...(s.why ? { why: s.why } : {}) })
  }

  private auditEnd(run: PublishRun) {
    this.audit(run, run.kind === 'publish' ? 'publicar' : 'desfazer (rollback)', run.state === 'done', {
      result: run.state === 'done' ? (run.kind === 'publish' ? 'no ar' : 'desfeito') : 'falhou',
      steps: run.steps.map((s) => ({ step: s.key, result: s.state, ms: s.ms ?? null })),
      totalMs: run.totalMs,
      ...(run.failedStep ? { failedStep: run.failedStep } : {}),
      ...(run.vars.tag ? { tag: run.vars.tag } : {}),
    })
  }

  private runsOf(id: string): PublishRun[] {
    return this.runs.get(id) ?? []
  }

  private lastPublish(id: string): PublishRun | undefined {
    return this.runsOf(id).filter((r) => r.kind === 'publish').at(-1)
  }

  runView(run: PublishRun): RunView {
    const { recipes: _r, events: _e, ...rest } = run
    const pub = run.kind === 'publish' ? run : undefined
    const reached = pub ? this.reached(pub) : []
    return {
      ...rest,
      steps: run.steps.map((s) => ({ ...s })),
      rollbackAvailable: !!pub && pub.state !== 'running' && !pub.rolledBack && reached.some((r) => r.rollback?.length),
      manualUndo: reached.filter((r) => !r.rollback?.length).map((r) => r.label),
    }
  }

  private load() {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, PublishRun[]>
      for (const [id, list] of Object.entries(raw)) {
        for (const r of list)
          if (r.state === 'running') {
            r.state = 'failed'
            r.events.push({ seq: (r.events.at(-1)?.seq ?? 0) + 1, at: new Date().toISOString(), kind: 'end', text: '✗ o servidor reiniciou no meio: confira o estado à mão' })
          }
        this.runs.set(id, list)
      }
    } catch {
      /* sem histórico */
    }
  }

  private save() {
    try {
      mkdirSync(join(this.d.dataDir, 'deploy'), { recursive: true })
      const tmp = `${this.file}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.runs), null, 1), 'utf8')
      renameSync(tmp, this.file)
    } catch (e) {
      console.error('deploy: falha ao gravar o histórico', e)
    }
  }
}
