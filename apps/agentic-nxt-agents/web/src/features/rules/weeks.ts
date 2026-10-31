// Semanas do ciclo em texto simples, a partir da regra do gerador.
import type { WeeksRule } from '~/lib/types'

export function weeksLabel(w: WeeksRule | null | undefined): string {
  if (!w) return '—'
  if (w.kind === 'fixed') return `${w.n} semanas`
  if (w.kind === 'race') return 'conforme a data da prova'
  return `de ${w.min} a ${w.max} semanas (padrão ${w.default}${w.byRaceDate ? '; com prova, conforme a data' : ''})`
}

/** Maior N que o gerador aceita (`race` não tem teto na regra: `null`). */
export const maxWeeks = (w: WeeksRule | null | undefined): number | null => (!w || w.kind === 'race' ? null : w.kind === 'fixed' ? w.n : w.max)
