// Orquestração do Lab: valida o pedido, resolve a versão (main ou trabalho), checa as
// pré-condições do alvo antes de gravar qualquer run, expande o lote (cenários × semanas,
// e a main junto no modo comparar) e roda tudo numa fila com limite de concorrência.
import { randomInt } from 'node:crypto'
import { PRODUCT_IDS, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { preflight } from './runners/mastra.js'
import { resolveSource, shasOf, type FeatureGet } from './sources.js'
import { newId, type LabStore, type Queue } from './store.js'
import { listTargets } from './targets.js'
import {
  LabError,
  type CompareRecord,
  type CompareRow,
  type CompareView,
  type GenerateRequest,
  type RunInput,
  type RunRecord,
  type Runner,
  type RunSource,
  type Scenario,
  type TargetKind,
  type TargetOption,
  type Verdict,
} from './types.js'

export type LabDeps = {
  store: LabStore
  queue: Queue
  main: Roots
  dataDir: string
  get: FeatureGet
  runners: Record<TargetKind, Runner>
  /** Pré-condição do Mastra (injetável nos testes). */
  preflight?: typeof preflight
  /** Alvos de uma versão (default: lidos do nxtapp-vps). */
  listTargets?: typeof listTargets
  processEnv?: NodeJS.ProcessEnv
}

/** Repos que cada tipo de alvo usa (o app entra pelos cards do run). */
const USED: Record<TargetKind, RepoKey[]> = { script: ['mastra', 'app'], mastra: ['mastra', 'agents', 'app'] }
const MOBILITY = new Set([5, 10, 15])

type Job = { record: RunRecord; target: TargetOption; roots: Roots }

export function normalizeInput(raw: GenerateRequest['input'], semana?: number): RunInput {
  if (!raw || typeof raw !== 'object') throw new LabError('input obrigatório', 400)
  if (!PRODUCT_IDS.includes(raw.product)) throw new LabError(`produto inválido: ${String(raw.product)}`, 400)
  if (!raw.anamnese || typeof raw.anamnese !== 'object' || Array.isArray(raw.anamnese)) throw new LabError('input.anamnese obrigatório (respostas da anamnese)', 400)
  const s = Number(semana ?? raw.semana ?? 1)
  const max = raw.product === 'running' ? 52 : 6
  if (!Number.isInteger(s) || s < 1 || s > max) throw new LabError(`semana deve ser 1–${max}`, 400)
  const seed = raw.seed == null ? randomInt(1, 0x7fffffff) : Number(raw.seed)
  if (!Number.isInteger(seed) || seed < 0) throw new LabError('seed deve ser um inteiro ≥ 0', 400)
  const mob = Number(raw.mobilityMinutes ?? 10)
  if (!MOBILITY.has(mob)) throw new LabError('mobilityMinutes deve ser 5, 10 ou 15', 400)
  return {
    product: raw.product,
    anamnese: raw.anamnese,
    semana: s,
    seed,
    ...(raw.userId ? { userId: String(raw.userId) } : {}),
    includeWarmup: !!raw.includeWarmup,
    includeMobility: !!raw.includeMobility,
    mobilityMinutes: mob as RunInput['mobilityMinutes'],
  }
}

export function verdictOf(main: RunRecord | null, work: RunRecord | null, scores: { main: number | null; work: number | null }): { verdict: Verdict; identical: boolean } {
  if (!main || !work || main.status === 'running' || work.status === 'running') return { verdict: 'pendente', identical: false }
  if (main.status === 'failed' || work.status === 'failed') return { verdict: 'falhou', identical: false }
  const identical = main.markdown === work.markdown
  if (scores.main != null && scores.work != null) {
    const d = scores.work - scores.main
    return { verdict: d > 0.005 ? 'melhorou' : d < -0.005 ? 'piorou' : 'igual', identical }
  }
  return { verdict: identical ? 'igual' : 'diferente', identical }
}

export class Lab {
  /** Execuções em andamento por run (o single espera a dele). */
  private inflight = new Map<string, Promise<RunRecord>>()

  constructor(private deps: LabDeps) {}

  async findTarget(kind: TargetKind, id: string, roots: Roots): Promise<TargetOption> {
    const t = (await (this.deps.listTargets ?? listTargets)(roots)).find((x) => x.kind === kind && x.id === id)
    if (!t) throw new LabError(`gerador ${kind}:${id} não existe nesta versão (${roots.mastra})`, 404)
    return t
  }

  private async checkTarget(target: TargetOption, roots: Roots) {
    if (target.kind !== 'mastra') return
    const pf = await (this.deps.preflight ?? preflight)(roots, this.deps.main, { dataDir: this.deps.dataDir, processEnv: this.deps.processEnv })
    if (!pf.ok) throw new LabError(`Mastra local indisponível: ${pf.problems.join('; ')}`, pf.status)
  }

  private async scenarios(req: GenerateRequest): Promise<(Scenario | null)[]> {
    const ids = req.batch?.scenarios ?? []
    if (!ids.length) return [null] // as respostas do próprio pedido
    const product = await this.deps.get<{ scenarios?: Scenario[] }>(`/api/products/${req.input.product}`).catch(() => null)
    const all = product?.scenarios ?? []
    return ids.map((id) => {
      const s = all.find((x) => x.id === id)
      if (!s) throw new LabError(`cenário ${id} não existe em ${req.input.product} (GET /api/products/${req.input.product})`, 404)
      return s
    })
  }

  /**
   * Valida, cria os runs (status `running`) e enfileira. Erros de pré-condição saem
   * aqui, antes de qualquer run ser gravado. `done` resolve quando todos terminarem.
   */
  async generate(req: GenerateRequest): Promise<{ runIds: string[]; compareId?: string; done: Promise<RunRecord[]> }> {
    if (!req?.target || (req.target.kind !== 'script' && req.target.kind !== 'mastra') || !req.target.id) throw new LabError('target { kind: script|mastra, id } obrigatório', 400)
    const base = normalizeInput(req.input)
    const compare = !!req.batch?.compareWithMain
    const work = await resolveSource(req.source, this.deps.main, this.deps.get)
    if (compare && work.source.kind === 'main') throw new LabError('comparar no ar × trabalho precisa da versão de um trabalho', 400)

    const sides: { source: RunSource; roots: Roots; workId?: string; target: TargetOption }[] = []
    const workTarget = await this.findTarget(req.target.kind, req.target.id, work.roots)
    if (workTarget.product !== base.product) throw new LabError(`${workTarget.id} é de ${workTarget.product}, não de ${base.product}`, 400)
    sides.push({ ...work, target: workTarget })
    if (compare) sides.unshift({ source: { kind: 'main' }, roots: { ...this.deps.main }, target: await this.findTarget(req.target.kind, req.target.id, this.deps.main) })
    for (const s of sides) await this.checkTarget(s.target, s.roots)

    const semanas = req.batch?.semanas?.length ? req.batch.semanas : [base.semana]
    const scenarios = await this.scenarios(req)
    const compareId = compare ? newId('cmp') : undefined
    const jobs: Job[] = []
    const pairs: CompareRecord['pairs'] = []
    for (const sc of scenarios) {
      for (const semana of semanas) {
        const input = normalizeInput(
          sc
            ? { ...base, anamnese: sc.answers, includeWarmup: !!sc.flags.includeWarmup, includeMobility: !!sc.flags.includeMobility, mobilityMinutes: sc.flags.mobilityMinutes ?? base.mobilityMinutes }
            : base,
          semana,
        )
        const ids: string[] = []
        const pairId = compareId ? newId('pair') : undefined
        for (const side of sides) {
          const record: RunRecord = {
            id: newId('run'),
            status: 'running',
            target: { kind: side.target.kind, id: side.target.id },
            source: side.source,
            input,
            markdown: '',
            json: null,
            seed: input.seed,
            durationMs: 0,
            shas: {},
            ...(side.workId ? { workId: side.workId } : {}),
            product: input.product,
            ...(sc ? { scenarioId: sc.id } : {}),
            ...(compareId ? { compareId, pairId } : {}),
            createdAt: new Date().toISOString(),
          }
          jobs.push({ record, target: side.target, roots: side.roots })
          ids.push(record.id)
        }
        if (compareId) pairs.push({ pairId: pairId!, scenarioId: sc?.id ?? 'pedido', label: sc?.label ?? 'respostas do pedido', semana, main: ids[0], work: ids[1] })
      }
    }

    for (const j of jobs) await this.deps.store.saveRun(j.record)
    if (compareId)
      await this.deps.store.saveCompare({ id: compareId, product: base.product, workId: work.workId!, target: req.target, pairs, createdAt: new Date().toISOString() })
    const byId = new Map(jobs.map((j) => [j.record.id, this.enqueue(j)]))
    // par terminado: o veredito vai no run do trabalho
    const paired = pairs.map((p) => Promise.all([byId.get(p.main)!, byId.get(p.work)!]).then(([m, w]) => this.stampVerdict(m, w)))
    const done = Promise.all([...byId.values()]).then(async (all) => {
      const stamped = new Map((await Promise.all(paired)).map((r) => [r.id, r]))
      return all.map((r) => stamped.get(r.id) ?? r)
    })
    return { runIds: jobs.map((j) => j.record.id), ...(compareId ? { compareId } : {}), done }
  }

  private enqueue(job: Job): Promise<RunRecord> {
    const p = this.deps.queue.run(() => this.execute(job)).finally(() => this.inflight.delete(job.record.id))
    this.inflight.set(job.record.id, p)
    return p
  }

  /** Roda um run e grava o resultado; falha vira `failed` com a mensagem — nunca `ok`. */
  async execute({ record, target, roots }: Job): Promise<RunRecord> {
    const started = Date.now()
    let out: RunRecord
    try {
      const { shas, dirty } = await shasOf(roots, USED[target.kind])
      record.shas = shas
      if (dirty.length) record.dirty = dirty
      const res = await this.deps.runners[target.kind](record.input, target, roots)
      out = {
        ...record,
        status: 'ok',
        markdown: res.markdown,
        json: res.json,
        seed: res.seed,
        ...(res.costUsd != null ? { costUsd: res.costUsd } : {}),
        ...(res.warnings?.length ? { warnings: res.warnings } : {}),
        durationMs: Date.now() - started,
      }
    } catch (e) {
      out = { ...record, status: 'failed', error: e instanceof Error ? e.message : String(e), durationMs: Date.now() - started }
    }
    await this.deps.store.saveRun(out)
    return out
  }

  /** Grava `verdict` no run do trabalho (nota da validação, se houver; senão markdown igual = "igual"). */
  async stampVerdict(main: RunRecord, work: RunRecord): Promise<RunRecord> {
    const { verdict } = verdictOf(main, work, { main: await this.score(main), work: await this.score(work) })
    if (verdict !== 'melhorou' && verdict !== 'piorou' && verdict !== 'igual') return work
    const out = { ...work, verdict }
    await this.deps.store.saveRun(out)
    return out
  }

  /** Pass-rate da validação do run (feature quality, `GET /api/runs/:id/validation`); `null` sem ela. */
  async score(r: RunRecord | null): Promise<number | null> {
    if (r?.status !== 'ok') return null
    const v = await this.deps.get<{ passRate?: number }>(`/api/runs/${r.id}/validation`).catch(() => null)
    return typeof v?.passRate === 'number' ? v.passRate : null
  }

  /** Runs que ficaram `running` de um server anterior viram `failed` (não há quem os termine). */
  async recoverInterrupted(): Promise<number> {
    let n = 0
    for (const r of await this.deps.store.listRuns()) {
      if (r.status !== 'running' || this.inflight.has(r.id)) continue
      await this.deps.store.saveRun({ ...r, status: 'failed', error: 'interrompido: o server reiniciou antes do fim' })
      n++
    }
    return n
  }

  /** Pares no ar × trabalho com o veredito por cenário (nota = pass-rate da validação, se houver). */
  async compareView(c: CompareRecord): Promise<CompareView> {
    const score = (r: RunRecord | null) => this.score(r)
    const rows: CompareRow[] = []
    for (const p of c.pairs) {
      const [m, w] = await Promise.all([this.deps.store.getRun(p.main), this.deps.store.getRun(p.work)])
      const scores = { main: await score(m), work: await score(w) }
      rows.push({
        scenario: { id: p.scenarioId, label: p.label },
        semana: p.semana,
        main: { runId: p.main, status: m?.status ?? 'failed', score: scores.main },
        work: { runId: p.work, status: w?.status ?? 'failed', score: scores.work, workId: c.workId },
        ...verdictOf(m, w, scores),
      })
    }
    const counts = { melhorou: 0, piorou: 0, igual: 0, diferente: 0, pendente: 0, falhou: 0 } as Record<Verdict, number>
    for (const r of rows) counts[r.verdict]++
    const { pairs: _p, ...rest } = c
    return { ...rest, rows, counts }
  }
}
