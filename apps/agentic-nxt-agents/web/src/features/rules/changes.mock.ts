// Mock do change-set de "mudar regras" (a T06 liga ao servidor): resumo e cópias tocadas.
import type { ChangeSetPreview, RuleChange, TouchedFile } from './types'


/** Pastas de cada gerador (skill no nxt-training-agents, script no nxtapp-vps). */
const GEN_PATHS: Record<string, { skill: string; script: string }> = {
  'nxt-lift-iniciante': { skill: 'nxt-lift-iniciante', script: 'nxt-lift-beginer-script' },
  'nxt-lift-iniciante-lesao': { skill: 'nxt-lift-iniciante-lesao', script: 'nxt-lift-beginer-lesao-script' },
  'nxt-lift-intermediario': { skill: 'nxt-lift-intermediario', script: 'nxt-lift-intermediate-script' },
  'nxt-lift-intermediario-lesao': { skill: 'nxt-lift-intermediario-lesao', script: 'nxt-lift-intermediate-lesao-script' },
  'nxt-lift-avancado': { skill: 'nxt-lift-avancado', script: 'nxt-lift-advanced-script' },
  'nxt-lift-avancado-lesao': { skill: 'nxt-lift-avancado-lesao', script: 'nxt-lift-advanced-lesao-script' },
}

const sibling = (gen: string) => (gen.endsWith('-lesao') ? gen.replace(/-lesao$/, '') : `${gen}-lesao`)

export function changeSetMock(generator: string, changes: RuleChange[]): ChangeSetPreview {
  const g = GEN_PATHS[generator] ?? GEN_PATHS['nxt-lift-iniciante']
  const s = GEN_PATHS[sibling(generator)] ?? g
  const summary = changes.map((c) => {
    if (c.kind === 'add') return `Adicionar “${c.exercise}” (tier ${c.tier}, ${c.group})${c.video ? '' : ' — sem vídeo no card'}`
    if (c.kind === 'remove') return `Remover “${c.exercise}” da lista curada`
    if (c.kind === 'tier') return `Mudar “${c.exercise}” do tier ${c.from} para ${c.to}`
    return `Semana ${c.week}: ${c.field === 'rir' ? 'RIR' : c.field === 'reps' ? 'reps' : 'séries'} do tier ${c.tier} de ${c.from} para ${c.to}`
  })
  const exChange = changes.some((c) => c.kind !== 'period')
  const periodChange = changes.some((c) => c.kind === 'period')
  const files: TouchedFile[] = []
  if (exChange)
    files.push(
      { repo: 'agents', path: `skills/${g.skill}/references/tier-list.md`, what: 'tabela de exercícios da skill' },
      { repo: 'agents', path: `skills/${s.skill}/references/tier-list.md`, what: 'cópia na versão irmã (com/sem lesão)' },
      { repo: 'agents', path: `skills/${g.skill.replace(/-lesao$/, '')}-lesao/references/tier-list-substituicoes.md`, what: 'status por região (✅/⚠/🚫) do exercício' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/tier-list.ts`, what: 'catálogo do script' },
      { repo: 'mastra', path: `packages/${s.script}/src/data/tier-list.ts`, what: 'catálogo do script irmão' },
      { repo: 'agents', path: `skills/${g.skill}/scripts/grade_runs.py`, what: 'nomes que o validador aceita' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/splits.ts`, what: 'variações que usam o exercício' },
    )
  if (changes.some((c) => c.kind === 'add')) files.push({ repo: 'app', path: 'apps/white-label/src/shared/domain/exercise-display.ts', what: 'nome de exibição e vídeo do card' })
  if (periodChange)
    files.push(
      { repo: 'agents', path: `skills/${g.skill}/references/periodizacao.md`, what: 'tabela semana × tier da skill' },
      { repo: 'agents', path: `skills/${s.skill}/references/periodizacao.md`, what: 'cópia na versão irmã' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/periodization.ts`, what: 'RIR/reps/séries do script' },
      { repo: 'mastra', path: `packages/${s.script}/src/data/periodization.ts`, what: 'cópia no script irmão' },
    )
  if (exChange && !periodChange) files.push({ repo: 'agents', path: `skills/${g.skill}/evals/evals.json`, what: 'casos de teste que citam o exercício' })
  const warnings = [
    'Nada muda no ar até o trabalho subir: a main dos repos NXT continua igual.',
    ...changes.filter((c) => c.kind === 'add' && !c.video).map((c) => `“${(c as { exercise: string }).exercise}” não tem vídeo no catálogo: o card do aluno sai sem o botão de vídeo.`),
    ...changes.filter((c) => c.kind === 'remove').map((c) => `“${(c as { exercise: string }).exercise}” aparece em variações de split: o trabalho escolhe o substituto do mesmo tier e grupo.`),
  ]
  return { summary, files, warnings }
}
