// Fixture: BLOCKED exportado; WARN e ADAPT_TEXT privados (não importáveis).
export const BLOCKED: Record<string, string[]> = {
  joelho: ['Afundo BW'],
  quadril: ['Afundo BW', 'Exercício Que Não Existe'],
}
const WARN: Record<string, string[]> = { joelho: ['Leg Press 45°'] }
const ADAPT_TEXT: Record<string, string> = { joelho: 'amplitude ≤90°' }
export const warnCount = () => Object.keys(WARN).length + Object.keys(ADAPT_TEXT).length
