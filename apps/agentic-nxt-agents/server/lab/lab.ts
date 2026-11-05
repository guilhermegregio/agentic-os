// Orquestração do Lab: valida o pedido, resolve a versão (main ou trabalho), checa as
// pré-condições do alvo e a regra do gerador (semana, dias, duração) antes de gravar
// qualquer run, expande o lote (cenários × semanas, ou o ciclo completo S1…SN, e a main
// junto no modo comparar) e roda tudo numa fila com limite de concorrência.
import { randomInt } from 'node:crypto'
import { GENERATORS, PRODUCT_IDS, type ProductRules, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { cycleChecks, cycleMismatches, slotTiers, weekChanges } from './cycle-checks.js'
import { cachedRules, checkSemana, constraintsOption, generatorOfTarget, resolveCycle, weeksOption, type PlanOf, type ResolvedCycle, type RulesOf } from './cycle.js'
import { costOfTarget, sumCost } from './cost.js'
import { preflight } from './runners/mastra.js'
import { planWithScript } from './runners/script.js'
import { resolveSource, shasOf, type FeatureGet } from './sources.js'
import { newId, Queue, type LabStore } from './store.js'
import { listTargets } from './targets.js'
import {
  LabError,
  type CompareRecord,
  type CompareRow,
  type CompareView,
  type CycleRecord,
  type CycleView,
  type CycleWeek,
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
  /** Regras do gerador numa raiz (default: `rulesFromScript` com cache). */
  rules?: RulesOf
  /** O que o gerador calcula para as respostas (default: worker do script). */
  plan?: PlanOf
  /** Hoje (AAAA-MM-DD): início da S1 nos ciclos medidos pela data da prova. */
  today?: () => string
}

/** Repos que cada tipo de alvo usa (o app entra pelos cards do run). */
const USED: Record<TargetKind, RepoKey[]> = { script: ['mastra', 'app'], mastra: ['mastra', 'agents', 'app'] }
const MOBILITY = new Set([5, 10, 15])

type Job = { record: RunRecord; target: TargetOption; roots: Roots; limits?: ResolvedCycle['limits'] }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function normalizeInput(raw: GenerateRequest['input'], semana?: number): RunInput {
  if (!raw || typeof raw !== 'object') throw new LabError('input obrigatório', 400)
  if (!PRODUCT_IDS.includes(raw.product)) throw new LabError(`produto inválido: ${String(raw.product)}`, 400)
  if (!raw.anamnese || typeof raw.anamnese !== 'object' || Array.isArray(raw.anamnese)) throw new LabError('input.anamnese obrigatório (respostas da anamnese)', 400)
  // o limite de cima é a regra do gerador (`checkSemana`), nunca um número fixo
  const s = Number(semana ?? raw.semana ?? 1)
  if (!Number.isInteger(s) || s < 1) throw new LabError('semana deve ser um inteiro ≥ 1', 400)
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
    ...(raw.today && DATE_RE.test(String(raw.today)) ? { today: String(raw.today) } : {}),
  }
}

/**
 * Data da prova do pedido nas respostas (Corrida: `dataProva`; Força p/ Corredores:
 * `raceDate`, com o início do ciclo em `today` se a anamnese não tiver). Os produtos
 * medidos por data guardam `today` no input: todas as semanas contam do mesmo dia.
 */
export function withRaceDate(input: RunInput, raceDate: string | undefined, today: string): RunInput {
  if (input.product === 'weight-training') return input
  const anamnese = { ...input.anamnese }
  const day = input.today ?? today
  if (raceDate) {
    if (input.product === 'running') anamnese.dataProva = raceDate
    else {
      anamnese.raceDate = raceDate
      if (!anamnese.startDate) anamnese.startDate = day
    }
  }
  return { ...input, anamnese, today: day }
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

  private rulesOf: RulesOf
  private planOf: PlanOf

  constructor(private deps: LabDeps) {
    this.rulesOf = deps.rules ?? cachedRules()
    this.planOf = deps.plan ?? planWithScript
  }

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

  private today = () => (this.deps.today ?? (() => new Date().toISOString().slice(0, 10)))()

  /** Regras + plano do ciclo do alvo para estas respostas (400 com o motivo se a regra recusar). */
  cycleOf(target: TargetOption, roots: Roots, input: RunInput): Promise<ResolvedCycle> {
    return resolveCycle({ target, roots, input, rulesOf: this.rulesOf, planOf: this.planOf })
  }

  /**
   * Valida, cria os runs (status `running`) e enfileira. Erros de pré-condição e de regra
   * (semana fora do ciclo, dias ou duração que o gerador não aceita) saem aqui, antes de
   * qualquer run ser gravado. `batch.cycle`: S1…SN do gerador, mesma seed e respostas,
   * agrupadas num ciclo (`DATA_DIR/cycles`). `done` resolve quando todos terminarem.
   */
  async generate(req: GenerateRequest): Promise<{ runIds: string[]; compareId?: string; cycleId?: string; cycleIds?: string[]; done: Promise<RunRecord[]> }> {
    if (!req?.target || (req.target.kind !== 'script' && req.target.kind !== 'mastra') || !req.target.id) throw new LabError('target { kind: script|mastra, id } obrigatório', 400)
    if (req.raceDate != null && (typeof req.raceDate !== 'string' || !DATE_RE.test(req.raceDate) || Number.isNaN(Date.parse(req.raceDate))))
      throw new LabError('raceDate deve ser uma data AAAA-MM-DD', 400)
    const today = this.today()
    const base = withRaceDate(normalizeInput(req.input), req.raceDate, today)
    const compare = !!req.batch?.compareWithMain
    const cycle = !!req.batch?.cycle
    const work = await resolveSource(req.source, this.deps.main, this.deps.get)
    if (compare && work.source.kind === 'main') throw new LabError('comparar no ar × trabalho precisa da versão de um trabalho', 400)

    const sides: { source: RunSource; roots: Roots; workId?: string; target: TargetOption }[] = []
    const workTarget = await this.findTarget(req.target.kind, req.target.id, work.roots)
    if (workTarget.product !== base.product) throw new LabError(`${workTarget.id} é de ${workTarget.product}, não de ${base.product}`, 400)
    sides.push({ ...work, target: workTarget })
    if (compare) sides.unshift({ source: { kind: 'main' }, roots: { ...this.deps.main }, target: await this.findTarget(req.target.kind, req.target.id, this.deps.main) })
    for (const s of sides) await this.checkTarget(s.target, s.roots)

    const scenarios = await this.scenarios(req)
    const compareId = compare ? newId('cmp') : undefined
    const jobs: Job[] = []
    const pairs: CompareRecord['pairs'] = []
    const cycles: CycleRecord[] = []
    const primary: string[] = []
    for (const sc of scenarios) {
      const scInput = withRaceDate(
        normalizeInput(
          sc
            ? { ...base, anamnese: { ...sc.answers, ...pick(base.anamnese, ['dataProva', 'raceDate', 'startDate']) }, includeWarmup: !!sc.flags.includeWarmup, includeMobility: !!sc.flags.includeMobility, mobilityMinutes: sc.flags.mobilityMinutes ?? base.mobilityMinutes }
            : base,
        ),
        req.raceDate,
        today,
      )
      // a regra de cada versão: no ar e trabalho podem ter ciclos diferentes
      const resolved = await Promise.all(sides.map((side) => this.cycleOf(side.target, side.roots, scInput).catch((e) => Promise.reject(sides.length > 1 && e instanceof LabError ? new LabError(`${side.source.kind === 'main' ? 'no ar' : `trabalho ${side.workId}`}: ${e.message}`, e.status) : e))))
      const n = Math.min(...resolved.map((r) => r.plan.n))
      const semanas = cycle ? Array.from({ length: n }, (_, i) => i + 1) : req.batch?.semanas?.length ? req.batch.semanas.map(Number) : [scInput.semana]
      for (const semana of semanas)
        resolved.forEach((r, i) => {
          try {
            checkSemana(r.plan, semana)
          } catch (e) {
            const side = sides[i]
            throw sides.length > 1 && e instanceof LabError ? new LabError(`${side.source.kind === 'main' ? 'no ar' : `trabalho ${side.workId}`}: ${e.message}`, e.status) : e
          }
        })

      const scCycles = cycle
        ? sides.map((side, i): CycleRecord => {
            const gen = GENERATORS.find((g) => g.id === resolved[i].plan.generatorId)
            return {
              id: newId('cyc'),
              target: { kind: side.target.kind, id: side.target.id },
              source: side.source,
              input: { ...scInput, semana: 1 },
              seed: scInput.seed,
              runs: {},
              ...(side.workId ? { workId: side.workId } : {}),
              ...(req.by ? { by: req.by } : {}),
              ...(sides.length > 1 ? { side: side.source.kind === 'main' ? 'main' : 'work' } : {}),
              product: scInput.product,
              generatorId: resolved[i].plan.generatorId,
              plan: resolved[i].plan.weeks.slice(0, n),
              ...(sc ? { scenarioId: sc.id } : {}),
              title: [gen?.label ?? resolved[i].plan.generatorId, `S1–S${n}`, sc?.label, side.workId].filter(Boolean).join(' · '),
              createdAt: new Date().toISOString(),
            }
          })
        : []
      if (scCycles.length === 2) {
        scCycles[0].compareWith = scCycles[1].id
        scCycles[1].compareWith = scCycles[0].id
      }
      cycles.push(...scCycles)
      if (scCycles.length) primary.push(scCycles[0].id)

      for (const semana of semanas) {
        const input = normalizeInput(scInput, semana)
        const ids: string[] = []
        const pairId = compareId ? newId('pair') : undefined
        sides.forEach((side, i) => {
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
            ...(req.by ? { by: req.by } : {}),
            product: input.product,
            ...(sc ? { scenarioId: sc.id } : {}),
            ...(compareId ? { compareId, pairId } : {}),
            ...(scCycles[i] ? { cycleId: scCycles[i].id } : {}),
            createdAt: new Date().toISOString(),
          }
          if (scCycles[i]) scCycles[i].runs[String(semana)] = record.id
          jobs.push({ record, target: side.target, roots: side.roots, limits: resolved[i].limits })
          ids.push(record.id)
        })
        if (compareId) pairs.push({ pairId: pairId!, scenarioId: sc?.id ?? 'pedido', label: sc?.label ?? 'respostas do pedido', semana, main: ids[0], work: ids[1] })
      }
    }

    for (const j of jobs) await this.deps.store.saveRun(j.record)
    for (const c of cycles) await this.deps.store.saveCycle(c)
    if (compareId)
      await this.deps.store.saveCompare({ id: compareId, product: base.product, workId: work.workId!, target: req.target, ...(req.by ? { by: req.by } : {}), pairs, createdAt: new Date().toISOString() })
    const byId = new Map(jobs.map((j) => [j.record.id, this.enqueue(j)]))
    // par terminado: o veredito vai no run do trabalho
    const paired = pairs.map((p) => Promise.all([byId.get(p.main)!, byId.get(p.work)!]).then(([m, w]) => this.stampVerdict(m, w)))
    const done = Promise.all([...byId.values()]).then(async (all) => {
      const stamped = new Map((await Promise.all(paired)).map((r) => [r.id, r]))
      return all.map((r) => stamped.get(r.id) ?? r)
    })
    return {
      runIds: jobs.map((j) => j.record.id),
      ...(compareId ? { compareId } : {}),
      ...(primary.length ? { cycleId: primary[0], cycleIds: primary } : {}),
      done,
    }
  }

  private enqueue(job: Job): Promise<RunRecord> {
    const p = this.deps.queue.run(() => this.execute(job)).finally(() => this.inflight.delete(job.record.id))
    this.inflight.set(job.record.id, p)
    return p
  }

  /** Roda um run e grava o resultado; falha vira `failed` com a mensagem — nunca `ok`. */
  async execute({ record, target, roots, limits }: Job): Promise<RunRecord> {
    const started = Date.now()
    let out: RunRecord
    try {
      const { shas, dirty } = await shasOf(roots, USED[target.kind])
      record.shas = shas
      if (dirty.length) record.dirty = dirty
      const res = await this.deps.runners[target.kind](record.input, target, roots, limits)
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

  /** Raízes da versão de um ciclo; trabalho que sumiu (publicado) cai na main. */
  private async rootsOfSource(source: RunSource): Promise<Roots> {
    return (await resolveSource(source, this.deps.main, this.deps.get).catch(() => ({ roots: { ...this.deps.main } }))).roots
  }

  private async cycleWeeks(c: CycleRecord): Promise<CycleWeek[]> {
    return Promise.all(
      c.plan.map(async (w): Promise<CycleWeek> => {
        const runId = c.runs[String(w.semana)] ?? ''
        const r = runId ? await this.deps.store.getRun(runId) : null
        return { ...w, runId, status: r?.status ?? 'failed', passRate: await this.score(r), json: r?.json ?? null }
      }),
    )
  }

  /** `GET /api/cycles/:id`: semanas com a fase do produto, validações, progressão e no ar × trabalho. */
  async cycleView(c: CycleRecord): Promise<CycleView> {
    const [weeks, runs] = await Promise.all([this.cycleWeeks(c), Promise.all(Object.values(c.runs).map((id) => this.deps.store.getRun(id)))])
    const rules = await this.rulesOf(await this.rootsOfSource(c.source), c.generatorId).catch(() => null)
    const mismatches = rules ? cycleMismatches(weeks, rules) : []
    const costUsd = sumCost(runs)
    const view: CycleView = {
      id: c.id,
      title: c.title,
      product: c.product,
      generator: c.generatorId,
      target: c.target,
      source: c.source,
      seed: c.seed,
      anamnese: c.input.anamnese,
      weeks,
      checks: rules ? cycleChecks(weeks, rules, mismatches) : [{ text: 'Regras do gerador lidas', passed: false, evidence: `não deu para ler as regras de ${c.generatorId} na versão do ciclo` }],
      mismatches,
      slotTiers: rules ? slotTiers(weeks, rules) : {},
      durationMs: runs.reduce((n, r) => n + (r?.durationMs ?? 0), 0),
      ...(costUsd !== undefined ? { costUsd } : {}),
      createdAt: c.createdAt,
    }
    if (c.side === 'main' && c.compareWith) {
      const other = await this.deps.store.getCycle(c.compareWith)
      if (other?.workId) {
        const ow = await this.cycleWeeks(other)
        const wr = (await this.rulesOf(await this.rootsOfSource(other.source), other.generatorId).catch(() => null)) ?? rules
        const rows = []
        for (const m of weeks) {
          const w = ow.find((x) => x.semana === m.semana)
          if (!w) continue
          const [mr, wrun] = await Promise.all([this.deps.store.getRun(m.runId), this.deps.store.getRun(w.runId)])
          rows.push({
            semana: m.semana,
            main: { runId: m.runId, score: m.passRate },
            work: { runId: w.runId, score: w.passRate },
            verdict: verdictOf(mr, wrun, { main: m.passRate, work: w.passRate }).verdict,
            changes: wr && m.status === 'ok' && w.status === 'ok' ? weekChanges(m.json, w.json, wr) : [],
          })
        }
        view.compare = { workId: other.workId, title: other.title, weeks: ow, rows }
      }
    }
    return view
  }

  /** Alvos com o gerador, as semanas e restrições da regra e o custo (zero/histórico/sem histórico). */
  async describeTargets(targets: TargetOption[], roots: Roots): Promise<TargetOption[]> {
    const runs = await this.deps.store.listRuns()
    const rulesCache = new Map<string, Promise<ProductRules | null>>()
    // cada leitura de regra é um subprocesso: no máximo 2 de cada vez (máquina com pouca memória)
    const q = new Queue(2)
    const rulesFor = (id: string) => {
      if (!rulesCache.has(id)) rulesCache.set(id, q.run(() => this.rulesOf(roots, id)).catch(() => null))
      return rulesCache.get(id)!
    }
    return Promise.all(
      targets.map(async (t) => {
        const generatorId = generatorOfTarget(t)
        const rules = generatorId ? await rulesFor(generatorId) : null
        const weeks = rules ? weeksOption(rules) : undefined
        const constraints = rules ? constraintsOption(rules) : undefined
        return {
          ...t,
          ...(t.kind === 'script' && generatorId ? { generatorId } : {}),
          ...(weeks !== undefined ? { weeks } : {}),
          ...(constraints ? { constraints } : {}),
          cost: costOfTarget(t, runs),
        }
      }),
    )
  }
}

function pick(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as RunInput['anamnese']
}
