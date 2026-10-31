// Mapa de cópias: para cada gerador, onde cada regra está transcrita nos repos NXT.
// É o checklist da T06 (o que um trabalho de mudança de regra tem que tocar). Os
// caminhos foram conferidos nas mains; `real.test.ts` confere que existem (exceto a
// fonte única, que ainda não foi criada).
import { generator, pairOf, type GeneratorSpec } from './generators.js'
import type { RuleCopy, RuleSection } from './types.js'

const LIFT_SKILL: [string, RuleSection[]][] = [
  ['tier-list.md', ['exercises']],
  ['parametros.md', ['tiers', 'constraints']],
  ['periodizacao.md', ['periodization', 'constraints']],
  ...[2, 3, 4, 5, 6].map((n) => [`splits-${n}x.md`, ['splits', 'constraints']] as [string, RuleSection[]]),
]
const LIFT_SCRIPT: [string, string, RuleSection[]][] = [
  ['tier-list.ts', 'CATALOG', ['exercises']],
  ['params.ts', 'REST_STRAIGHT', ['tiers', 'constraints']],
  ['periodization.ts', 'PHASE_NAME', ['periodization', 'constraints']],
  ['splits.ts', 'chooseVariation', ['splits', 'constraints']],
]
const RUN_SKILL: [string, RuleSection[]][] = [
  ['metodos.md', ['running']],
  ['prioridade-metodos.md', ['running']],
  ...['economia', 'lt2', 'muscular', 'vo2max'].map((l) => [`templates-${l}.md`, ['running']] as [string, RuleSection[]]),
  ['periodizacao.md', ['periodization', 'constraints']],
]
const RUN_SCRIPT: [string, string, RuleSection[]][] = [
  ['methods.ts', 'METHODS', ['running']],
  ['templates.ts', 'TEMPLATES', ['running']],
  ['periodization.ts', 'weekPlan', ['periodization', 'constraints']],
]
/** Força p/ Corredores: `types.ts` e `macro.ts` ficam fora de `data/`, mas são regra (dias, durações, ciclo). */
const SR_SCRIPT: [string, string, RuleSection[]][] = [
  ['data/pool.ts', 'POOL', ['exercises']],
  ['data/slots.ts', 'SLOTS', ['exercises']],
  ['data/rules.ts', 'TIER_ROLES', ['tiers']],
  ['data/phases.ts', 'PHASE_DISTRIBUTION_BY_CYCLE', ['periodization', 'constraints']],
  ['macro.ts', 'DEFAULT_CYCLE_WEEKS', ['constraints']],
  ['types.ts', 'SessionsPerWeek', ['constraints']],
]

/** Nível do validador: apêndice B (invariantes) e D (tier-list) do `validator-prompt.md`. */
const VALIDATOR_LEVEL: Record<string, { b: string; d: string }> = {
  'nxt-lift-iniciante': { b: 'B.2', d: 'D.1' },
  'nxt-lift-intermediario': { b: 'B.3', d: 'D.2' },
  'nxt-lift-avancado': { b: 'B.4', d: 'D.3' },
}

const skillRef = (skill: string, file: string) => `skills/${skill}/references/${file}`
const scriptData = (g: GeneratorSpec, file: string) => `packages/${g.script}/src/data/${file}`

function skillCopies(g: GeneratorSpec, copy: RuleCopy['copy']): RuleCopy[] {
  if (!g.skill) return []
  const files = g.product === 'running' ? RUN_SKILL : LIFT_SKILL
  return files.map(([f, covers]) => ({ copy, repo: 'agents', path: skillRef(g.skill!, f), covers }))
}

function scriptCopies(g: GeneratorSpec, copy: RuleCopy['copy']): RuleCopy[] {
  if (g.product === 'strength-runners')
    return SR_SCRIPT.map(([f, symbol, covers]) => ({ copy, repo: 'mastra', path: `packages/${g.script}/src/${f}`, symbol, covers }))
  const files = g.product === 'running' ? RUN_SCRIPT : LIFT_SCRIPT
  return files.map(([f, symbol, covers]) => ({ copy, repo: 'mastra', path: scriptData(g, f), symbol, covers }))
}

/** Mapa gerador → arquivos de cada cópia da regra. */
export function copiesOf(generatorId: string): RuleCopy[] {
  const g = generator(generatorId)
  const out: RuleCopy[] = []
  const all: RuleSection[] =
    g.product === 'running'
      ? ['periodization', 'constraints', 'running']
      : ['tiers', 'exercises', 'splits', 'periodization', 'constraints', ...(g.kind === 'lesao' ? (['injury'] as const) : [])]

  // Fonte única: ainda não existe em gerador nenhum; nasce com o trabalho "consolidar regras".
  // `nxt-strength-runners` não tem skill: a pasta `skills/nxt-strength-runners/` nasce com esse trabalho.
  out.push({ copy: 'fonte-unica', repo: 'agents', path: `skills/${g.skill ?? g.id}/rules.json`, covers: all })

  out.push(...skillCopies(g, 'skill'), ...scriptCopies(g, 'script'))

  if (g.product === 'weight-training') {
    const pair = pairOf(g.id)
    if (g.kind === 'base' && pair) {
      // A regra base está duplicada no gerador -lesao (skill e script).
      out.push(...skillCopies(pair, 'lesao'), ...scriptCopies(pair, 'lesao'))
    }
    if (g.kind === 'lesao') {
      out.push(
        { copy: 'lesao', repo: 'mastra', path: scriptData(g, 'lesao.ts'), symbol: 'BLOCKED', covers: ['injury'] },
        { copy: 'lesao', repo: 'agents', path: skillRef(g.skill!, 'tier-list-substituicoes.md'), covers: ['injury', 'exercises'] },
        { copy: 'lesao', repo: 'agents', path: skillRef(g.skill!, 'regras-por-regiao.md'), covers: ['injury'] },
        { copy: 'lesao', repo: 'agents', path: skillRef(g.skill!, 'parametros-lesao.md'), covers: ['injury'] },
      )
    }
    out.push(
      { copy: 'video', repo: 'mastra', path: 'specs/exercicios-unificados-com-videos.csv', covers: ['exercises'] },
      // Gerado do CSV por `apps/nxt-agents/scripts/build-exercise-catalog.ts`.
      { copy: 'video', repo: 'mastra', path: 'apps/nxt-agents/src/lib/exercise-catalog.ts', covers: ['exercises'] },
    )
    const lvl = VALIDATOR_LEVEL[g.kind === 'lesao' ? g.id.replace(/-lesao$/, '') : g.id]
    const vp = '10-projects/nxt-training-agents/specs/validator-prompt.md'
    if (lvl) {
      out.push(
        { copy: 'validador', repo: 'vault-nxt', path: vp, symbol: `Apêndice ${lvl.b}`, covers: ['periodization', 'splits', 'tiers', 'constraints'] },
        { copy: 'validador', repo: 'vault-nxt', path: vp, symbol: `Apêndice ${lvl.d}`, covers: ['exercises'] },
      )
      if (g.kind === 'lesao') out.push({ copy: 'validador', repo: 'vault-nxt', path: vp, symbol: 'Apêndice B.5', covers: ['injury'] })
    }
    out.push({
      copy: 'n8n',
      repo: 'app',
      path: 'apps/n8n-workflows/workflows/weight-training-free/nxt-app-weight-training-free-06-ai-parser.json',
      symbol: 'ValidateCuratedList#CURATED_EN',
      covers: ['exercises'],
    })
  }
  return out
}
