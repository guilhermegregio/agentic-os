// Custo por alvo. Script: zero (sem LLM). Mastra: faixa (mínimo, mediana, máximo) dos
// runs REAIS daquele workflow que registraram `costUsd` — cada run é uma semana, então
// a faixa já é por semana. Sem nenhum: `none` ("sem histórico"), nunca um valor inventado.
import type { RunRecord, TargetCost, TargetOption } from './types.js'

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Arredonda para 6 casas (centavos de centavo) sem perder o zero exato. */
const r6 = (n: number) => Math.round(n * 1e6) / 1e6

export function costOfTarget(t: Pick<TargetOption, 'kind' | 'id'>, runs: RunRecord[]): TargetCost {
  if (t.kind === 'script') return { kind: 'zero' }
  const costs = runs.filter((r) => r.target.kind === 'mastra' && r.target.id === t.id && r.status === 'ok' && typeof r.costUsd === 'number' && Number.isFinite(r.costUsd)).map((r) => r.costUsd!)
  if (!costs.length) return { kind: 'none' }
  return { kind: 'history', min: r6(Math.min(...costs)), median: r6(median(costs)), max: r6(Math.max(...costs)), runs: costs.length }
}

/** Soma dos custos reais dos runs; ausente se algum não registrou. */
export function sumCost(runs: (Pick<RunRecord, 'costUsd'> | null)[]): number | undefined {
  if (!runs.length || runs.some((r) => typeof r?.costUsd !== 'number')) return undefined
  return r6(runs.reduce((n, r) => n + r!.costUsd!, 0))
}
