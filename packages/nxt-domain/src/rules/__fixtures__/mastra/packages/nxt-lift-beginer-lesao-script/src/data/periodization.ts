// Fixture: 3 semanas, a última nomeada como deload.
export const PHASE_NAME: Record<number, string> = { 1: 'Adaptação', 2: 'Pico', 3: 'Deload Ativo' }
export const RIR_BY_WEEK: Record<number, number> = { 1: 3, 2: 2, 3: 4 }
export const REPS_BY_WEEK: Record<number, Record<string, number>> = {
  1: { S: 8, A: 10, B: 12 },
  2: { S: 10, A: 12, B: 15 },
  3: { S: 7, A: 8, B: 11 },
}
export const SERIES_BY_WEEK: Record<number, Record<string, number>> = {
  1: { S: 3, A: 3, B: 3 },
  2: { S: 4, A: 4, B: 3 },
  3: { S: 4, A: 4, B: 3 },
}
