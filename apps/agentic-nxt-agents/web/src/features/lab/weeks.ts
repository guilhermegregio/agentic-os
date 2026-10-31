// Semanas do ciclo no Lab, pela regra do gerador (o server confere de novo ao gerar):
// - N fixo (musculação: 6/5/6);
// - faixa (Força p/ Corredores 4–12): data da prova → duração da anamnese → padrão;
// - pela data da prova (Corrida no modo prova); no modo contínuo o script calcula o ciclo.
import type { AnamneseAnswers, TargetCost } from '~/lib/types'
import { usd } from '~/lib/format'
import type { TargetOption } from './types'

export type WeekPlan = {
  /** `null` = o N só sai do script ao gerar (ou falta a data da prova). */
  n: number | null
  /** De onde saiu o N, em texto simples. */
  basis: string
  mode: 'fixed' | 'range' | 'race' | 'continuo' | 'level'
  range?: { min: number; max: number; default: number }
  /** Corrida no modo prova sem a data. */
  needsDate?: boolean
  /** Pedido fora do que a regra aceita (o server recusa com o mesmo motivo). */
  error?: string
}

const DAY = 86_400_000
export const today = () => new Date().toISOString().slice(0, 10)

/** Semanas até a prova, como o script conta (`ceil(dias / 7)`); `null` sem data ou prova no passado. */
export function weeksUntil(date: string | undefined, from: string): number | null {
  if (!date) return null
  const d = Date.parse(`${date}T00:00:00Z`)
  const t = Date.parse(`${from}T00:00:00Z`)
  if (Number.isNaN(d) || Number.isNaN(t) || d <= t) return null
  return Math.ceil((d - t) / (7 * DAY))
}

const LEVEL: Record<string, string> = { beginner: 'iniciante', intermediate: 'intermediario', advanced: 'avancado' }

/** Gerador de musculação que o nível da anamnese escolhe (Mastra de musculação não tem gerador fixo). */
export const levelGenerator = (a: AnamneseAnswers) => {
  const lvl = LEVEL[String(a.skillLevel ?? '')]
  return lvl ? `nxt-lift-${lvl}${a.injury === 'active' ? '-lesao' : ''}` : undefined
}

export function planWeeks(target: TargetOption | undefined, targets: TargetOption[], a: AnamneseAnswers, raceDate: string): WeekPlan {
  const w = target?.weeks
  if (typeof w === 'number') return { n: w, basis: 'ciclo fixo do gerador', mode: 'fixed' }
  if (w == null) {
    const gen = levelGenerator(a)
    const t = targets.find((x) => x.generatorId && x.generatorId === gen)
    if (t && typeof t.weeks === 'number') return { n: t.weeks, basis: `pelo nível da anamnese (${t.label.replace(/^Script /, '')})`, mode: 'level' }
    return { n: null, basis: 'sai do nível da anamnese ao gerar', mode: 'level' }
  }
  if (w === 'race') {
    if (a.modo === 'continuo') return { n: null, basis: 'modo contínuo: o script calcula o ciclo que se repete', mode: 'continuo' }
    const n = weeksUntil(typeof a.dataProva === 'string' ? a.dataProva : raceDate || undefined, today())
    return n ? { n: Math.min(52, n), basis: 'até a data da prova', mode: 'race' } : { n: null, basis: 'informe a data da prova', mode: 'race', needsDate: true }
  }
  const fromRace = weeksUntil(raceDate || undefined, typeof a.startDate === 'string' && a.startDate ? a.startDate : today())
  if (fromRace != null) return { n: Math.min(w.max, Math.max(w.min, fromRace)), basis: 'pela data da prova', mode: 'range', range: w }
  if (a.planDuration != null && a.planDuration !== '') {
    const d = Number(a.planDuration)
    if (!Number.isInteger(d) || d < w.min || d > w.max) return { n: null, basis: 'pela anamnese (duração do ciclo)', mode: 'range', range: w, error: `o ciclo tem de ${w.min} a ${w.max} semanas (anamnese pede ${String(a.planDuration)})` }
    return { n: d, basis: 'pela anamnese (duração do ciclo)', mode: 'range', range: w }
  }
  return { n: w.default, basis: 'padrão do gerador (sem prova nem duração na anamnese)', mode: 'range', range: w }
}

/** Custo antes de confirmar: script = 0; Mastra = faixa do histórico × semanas; sem histórico = sem número. */
export function costText(cost: TargetCost | undefined, weeks: number): { text: string; runs?: string } {
  if (!cost) return { text: 'custo: —' }
  if (cost.kind === 'zero') return { text: 'custo: 0' }
  if (cost.kind === 'none') return { text: 'custo: sem histórico' }
  const x = (v: number) => usd(v * weeks)
  return {
    text: `custo: ${x(cost.min)} – ${x(cost.median)} – ${x(cost.max)} (mín – mediana – máx${weeks > 1 ? ` × ${weeks} semanas` : ''})`,
    runs: `${cost.runs} run${cost.runs === 1 ? '' : 's'} reais`,
  }
}
