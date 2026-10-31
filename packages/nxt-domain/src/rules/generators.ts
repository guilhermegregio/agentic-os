// Os geradores NXT: cada um tem regras e script próprios. Versões com lesão são
// geradores separados. O id é o nome da pasta da skill (o protótipo usa esses ids).
import type { ProductId } from '../types.js'

export type GeneratorSpec = {
  id: string
  product: ProductId
  kind: 'base' | 'lesao'
  label: string
  /** Pasta em `nxtapp-vps/packages/`. */
  script: string
  /** Pasta em `nxt-training-agents/skills/`; `null` = gerador sem skill. */
  skill: string | null
}

export const GENERATORS: GeneratorSpec[] = [
  { id: 'nxt-lift-iniciante', product: 'weight-training', kind: 'base', label: 'Musculação — iniciante', script: 'nxt-lift-beginer-script', skill: 'nxt-lift-iniciante' },
  { id: 'nxt-lift-iniciante-lesao', product: 'weight-training', kind: 'lesao', label: 'Musculação — iniciante com lesão', script: 'nxt-lift-beginer-lesao-script', skill: 'nxt-lift-iniciante-lesao' },
  { id: 'nxt-lift-intermediario', product: 'weight-training', kind: 'base', label: 'Musculação — intermediário', script: 'nxt-lift-intermediate-script', skill: 'nxt-lift-intermediario' },
  { id: 'nxt-lift-intermediario-lesao', product: 'weight-training', kind: 'lesao', label: 'Musculação — intermediário com lesão', script: 'nxt-lift-intermediate-lesao-script', skill: 'nxt-lift-intermediario-lesao' },
  { id: 'nxt-lift-avancado', product: 'weight-training', kind: 'base', label: 'Musculação — avançado', script: 'nxt-lift-advanced-script', skill: 'nxt-lift-avancado' },
  { id: 'nxt-lift-avancado-lesao', product: 'weight-training', kind: 'lesao', label: 'Musculação — avançado com lesão', script: 'nxt-lift-advanced-lesao-script', skill: 'nxt-lift-avancado-lesao' },
  { id: 'nxt-strength-runners', product: 'strength-runners', kind: 'base', label: 'Força para Corredores', script: 'nxt-strength-runners-script', skill: null },
  { id: 'nxt-run', product: 'running', kind: 'base', label: 'Corrida', script: 'nxt-run-script', skill: 'nxt-run' },
]

export function generator(id: string): GeneratorSpec {
  const g = GENERATORS.find((x) => x.id === id)
  if (!g) throw new Error(`gerador desconhecido: ${id} (conhecidos: ${GENERATORS.map((x) => x.id).join(', ')})`)
  return g
}

/** Gerador base de um `-lesao` (e vice-versa): o par que duplica as regras. */
export function pairOf(id: string): GeneratorSpec | null {
  const g = generator(id)
  const other = g.kind === 'lesao' ? g.id.replace(/-lesao$/, '') : `${g.id}-lesao`
  return GENERATORS.find((x) => x.id === other) ?? null
}
