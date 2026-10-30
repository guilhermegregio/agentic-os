// "Testar e comparar": linhas no ar × trabalho por cenário, lidas dos runs que o Lab
// grava em `DATA_DIR/runs/<id>.json`. Só entra run com nota (pass-rate da validação);
// sem runs com nota, a lista fica vazia.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProductId } from '@agentic-os/nxt-domain'
import type { Scenario } from './meta.js'

/** Campos do run do Lab que importam aqui (o resto do shape é da feature Lab). */
export interface StoredRun {
  id: string
  createdAt?: string
  scenarioId?: string
  workId?: string
  source?: { kind?: 'main' | 'worktree'; workId?: string }
  input?: { product?: string; anamnese?: Record<string, unknown>; includeWarmup?: boolean; includeMobility?: boolean; scenarioId?: string }
  passRate?: number
  score?: number
  validation?: { passRate?: number; score?: number }
}

export type TestRow = {
  scenario: Scenario
  main: { runId: string; score: number }
  work?: { runId: string; score: number; workId: string }
}

export async function readRuns(dataDir: string): Promise<StoredRun[]> {
  const dir = join(dataDir, 'runs')
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
  const runs = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8').then((s) => JSON.parse(s) as StoredRun, () => null)))
  return runs.filter((r): r is StoredRun => !!r?.id)
}

const scoreOf = (r: StoredRun) => [r.passRate, r.score, r.validation?.passRate, r.validation?.score].find((v): v is number => typeof v === 'number')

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

const workOf = (r: StoredRun) => r.workId ?? r.source?.workId
const newest = (rs: StoredRun[]) => [...rs].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0]

export function testRows(product: ProductId, scenarios: Scenario[], runs: StoredRun[]): TestRow[] {
  const scored = runs.filter((r) => r.input?.product === product && scoreOf(r) != null)
  const rows: TestRow[] = []
  for (const scenario of scenarios) {
    const mine = scored.filter((r) => matches(r, scenario))
    const main = newest(mine.filter((r) => !workOf(r) && r.source?.kind !== 'worktree'))
    if (!main) continue
    const work = newest(mine.filter((r) => workOf(r)))
    rows.push({
      scenario,
      main: { runId: main.id, score: scoreOf(main)! },
      ...(work ? { work: { runId: work.id, score: scoreOf(work)!, workId: workOf(work)! } } : {}),
    })
  }
  return rows
}
