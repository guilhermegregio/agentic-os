// "Testar e comparar": uma linha por cenário com o run no ar e o do trabalho, lidos dos
// runs que o Lab grava em `DATA_DIR/runs/<id>.json`. O par vem do próprio run
// (`pairId` + `scenarioId` + `source`); a nota é o pass-rate da validação (feature
// Qualidade, pela API dela) e o veredito é o que o Lab gravou no run do trabalho ou,
// sem ele, a diferença de nota.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProductId } from '@agentic-os/nxt-domain'
import type { Scenario } from './meta.js'

export type RunStatus = 'running' | 'ok' | 'failed'
export type Verdict = 'melhorou' | 'piorou' | 'igual' | 'diferente' | 'pendente' | 'falhou'

/** Campos do run do Lab que importam aqui (o resto do shape é da feature Lab). */
export interface StoredRun {
  id: string
  status?: RunStatus
  createdAt?: string
  product?: string
  scenarioId?: string
  pairId?: string
  compareId?: string
  cycleId?: string
  workId?: string
  source?: { kind?: 'main' | 'worktree'; workId?: string }
  input?: { product?: string; anamnese?: Record<string, unknown>; includeWarmup?: boolean; includeMobility?: boolean; scenarioId?: string; semana?: number }
  markdown?: string
  verdict?: 'melhorou' | 'piorou' | 'igual'
  passRate?: number
  score?: number
  validation?: { passRate?: number; score?: number }
}

export type TestSide = { runId: string; status: RunStatus; score: number | null; semana?: number }

export type TestWeek = { semana: number; main?: TestSide; work?: TestSide & { workId: string }; verdict?: Verdict }

export type TestRow = {
  scenario: Scenario
  main?: TestSide
  work?: TestSide & { workId: string }
  /** Só com o par (no ar × trabalho). */
  verdict?: Verdict
  /** O mesmo lote em várias semanas (semanas escolhidas ou ciclo completo): um par por semana. */
  weeks?: TestWeek[]
  /** Ciclo completo do lado do trabalho (ou da main, sem trabalho). */
  cycleId?: string
}

/** Nota de um run (pass-rate 0–1) ou `null` sem validação. */
export type ScoreOf = (r: StoredRun) => Promise<number | null>

export async function readRuns(dataDir: string): Promise<StoredRun[]> {
  const dir = join(dataDir, 'runs')
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
  const runs = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8').then((s) => JSON.parse(s) as StoredRun, () => null)))
  return runs.filter((r): r is StoredRun => !!r?.id)
}

/** Nota gravada no próprio arquivo do run (runs antigos/importados), antes de perguntar à validação. */
export const storedScore = (r: StoredRun) => [r.passRate, r.score, r.validation?.passRate, r.validation?.score].find((v): v is number => typeof v === 'number') ?? null

const statusOf = (r: StoredRun): RunStatus => r.status ?? 'ok'
const productOf = (r: StoredRun) => r.product ?? r.input?.product

const same = (a: unknown, b: unknown) => {
  const norm = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort().join(',') : v == null ? '' : String(v))
  return norm(a) === norm(b)
}

/** O run é deste cenário: pelo id gravado ou pelas mesmas respostas e add-ons. */
export function matches(r: StoredRun, s: Scenario): boolean {
  if (r.scenarioId || r.input?.scenarioId) return (r.scenarioId ?? r.input?.scenarioId) === s.id
  const a = r.input?.anamnese
  if (!a) return false
  return (
    Object.entries(s.answers).every(([k, v]) => same(a[k], v)) &&
    !!r.input?.includeWarmup === !!s.flags.includeWarmup &&
    !!r.input?.includeMobility === !!s.flags.includeMobility
  )
}

export const workOf = (r: StoredRun) => r.workId ?? (r.source?.kind === 'worktree' ? r.source.workId : undefined)
const byNewest = (a: StoredRun, b: StoredRun) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id)
const newest = (rs: StoredRun[]) => [...rs].sort(byNewest)[0]

/** Trabalho comparado na aba: o pedido, ou o do run de trabalho mais novo entre os em aberto. */
export function pickWork(product: ProductId, runs: StoredRun[], open: string[], wanted?: string): string | undefined {
  if (wanted) return open.includes(wanted) ? wanted : undefined
  const last = newest(runs.filter((r) => productOf(r) === product && open.includes(workOf(r) ?? '')))
  return last ? workOf(last) : undefined
}

/** Mesmo veredito do Lab (`verdictOf`): nota primeiro; sem nota, markdown igual = "igual". */
export function verdictOf(main: StoredRun, work: StoredRun, scores: { main: number | null; work: number | null }): Verdict {
  const [m, w] = [statusOf(main), statusOf(work)]
  if (m === 'running' || w === 'running') return 'pendente'
  if (m === 'failed' || w === 'failed') return 'falhou'
  if (scores.main != null && scores.work != null) {
    const d = scores.work - scores.main
    return d > 0.005 ? 'melhorou' : d < -0.005 ? 'piorou' : 'igual'
  }
  if (work.verdict) return work.verdict
  return main.markdown != null && main.markdown === work.markdown ? 'igual' : 'diferente'
}

export async function testRows(product: ProductId, scenarios: Scenario[], runs: StoredRun[], opts: { workId?: string; score: ScoreOf }): Promise<TestRow[]> {
  const mine = runs.filter((r) => productOf(r) === product)
  const side = async (r: StoredRun): Promise<TestSide> => ({
    runId: r.id,
    status: statusOf(r),
    score: statusOf(r) === 'ok' ? (storedScore(r) ?? (await opts.score(r))) : null,
    ...(r.input?.semana ? { semana: r.input.semana } : {}),
  })
  return Promise.all(
    scenarios.map(async (scenario): Promise<TestRow> => {
      const rs = mine.filter((r) => matches(r, scenario))
      const work = opts.workId ? newest(rs.filter((r) => workOf(r) === opts.workId)) : undefined
      const mains = rs.filter((r) => !workOf(r))
      // o par do run do trabalho; sem par (run avulso), a main mais nova do cenário
      const main = (work?.pairId ? mains.find((r) => r.pairId === work.pairId) : undefined) ?? newest(mains)
      const [m, w] = await Promise.all([main ? side(main) : undefined, work ? side(work) : undefined])
      const weeks = await weekRows(rs, work ?? main, mains, opts.workId, side)
      const cycleId = (work ?? main)?.cycleId
      return {
        scenario,
        ...(m ? { main: m } : {}),
        ...(w ? { work: { ...w, workId: opts.workId! } } : {}),
        ...(main && work ? { verdict: verdictOf(main, work, { main: m!.score, work: w!.score }) } : {}),
        ...(weeks ? { weeks } : {}),
        ...(cycleId ? { cycleId } : {}),
      }
    }),
  )
}

/**
 * Pares por semana do mesmo lote do run escolhido (mesmo `compareId`, ou mesmo `cycleId`
 * sem trabalho). `undefined` quando o lote tem uma semana só.
 */
async function weekRows(
  rs: StoredRun[],
  pivot: StoredRun | undefined,
  mains: StoredRun[],
  workId: string | undefined,
  side: (r: StoredRun) => Promise<TestSide>,
): Promise<TestWeek[] | undefined> {
  if (!pivot) return undefined
  const sameBatch = (r: StoredRun) => (pivot.compareId ? r.compareId === pivot.compareId : pivot.cycleId ? r.cycleId === pivot.cycleId : false)
  const batch = rs.filter(sameBatch)
  const isWork = !!workId && workOf(pivot) === workId
  const pivots = batch.filter((r) => (isWork ? workOf(r) === workId : !workOf(r)))
  const semanas = [...new Set(pivots.map((r) => r.input?.semana).filter((s): s is number => typeof s === 'number'))].sort((a, b) => a - b)
  if (semanas.length < 2) return undefined
  return Promise.all(
    semanas.map(async (semana): Promise<TestWeek> => {
      const p = newest(pivots.filter((r) => r.input?.semana === semana))
      const m = isWork ? (p.pairId ? mains.find((r) => r.pairId === p.pairId) : undefined) : p
      const w = isWork ? p : undefined
      const [ms, ws] = await Promise.all([m ? side(m) : undefined, w ? side(w) : undefined])
      return {
        semana,
        ...(ms ? { main: ms } : {}),
        ...(ws ? { work: { ...ws, workId: workId! } } : {}),
        ...(m && w ? { verdict: verdictOf(m, w, { main: ms!.score, work: ws!.score }) } : {}),
      }
    }),
  )
}
