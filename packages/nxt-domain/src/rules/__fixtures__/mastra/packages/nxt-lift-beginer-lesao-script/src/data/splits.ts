// Fixture: duas frequências; o SEQ não é exportado (como no script real).
type Slot = { grupo: string; tier: string }
export const DAY_SKELETON: Record<string, Slot[]> = {
  FULLBODY_A: [{ grupo: 'quadriceps', tier: 'S' }, { grupo: 'peitoral', tier: 'A' }],
  FULLBODY_B: [{ grupo: 'peitoral', tier: 'A' }],
}
const SEQ: Record<number, { sessionDay: number; dayType: string; subName?: string }[]> = {
  2: [
    { sessionDay: 2, dayType: 'FULLBODY_A' },
    { sessionDay: 5, dayType: 'FULLBODY_B' },
  ],
  3: [
    { sessionDay: 1, dayType: 'FULLBODY_A', subName: 'FULL A' },
    { sessionDay: 3, dayType: 'FULLBODY_B' },
    { sessionDay: 5, dayType: 'FULLBODY_A' },
  ],
}
const VAR_NAME: Record<number, string> = { 2: 'Full Body A/B', 3: 'Full Body A/B/C' }
export function chooseVariation(freq: number, tempo: number, semana: number) {
  return { num: 1, nome: VAR_NAME[freq], arquetipo: tempo === 30 && semana < 6 ? 'tempo-reduzido' : 'classica', days: SEQ[freq] }
}
