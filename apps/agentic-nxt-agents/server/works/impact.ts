import { compareQuestions, questions, type ProductId, type Question, type RepoKey, type Roots, type Surface } from '@agentic-os/nxt-domain'
import type { DiffFile, Impact, ImpactPlace } from './types.js'

/**
 * "O que muda (e precisa mudar junto)": lugares afetados pelo trabalho, vindos do
 * catálogo de perguntas da versão do trabalho (nxt-domain `questions` × main) e dos
 * arquivos tocados. Pergunta mexida com lugar `diff` vira bloqueio — o trabalho não
 * vai para "Sua validação" assim.
 */

const PLACE_LABEL: Record<ImpactPlace, string> = {
  anamnese: 'Anamnese',
  preferencias: 'Preferências do plano',
  resumo: 'Resumo do plano',
  mastra: 'Mastra',
  skill: 'Skill',
  script: 'Script',
  cards: 'Cards do app',
}

const SURFACE_PLACE: Record<Surface, ImpactPlace> = { anamnese: 'anamnese', preferencias: 'preferencias', resumo: 'resumo', mastra: 'mastra', gerador: 'script' }

/** Lugar de um arquivo alterado, pelo caminho dentro do repo. */
export function placeOfFile(repo: RepoKey, path: string): ImpactPlace | null {
  if (repo === 'app') {
    if (path.startsWith('packages/anamnese-core/')) return 'anamnese'
    if (path.startsWith('packages/plan-core/') || path.startsWith('apps/white-label/src/plan/')) return 'preferencias'
    if (path.startsWith('apps/white-label/src/app/(app)/plan/')) return 'resumo'
    if (path.startsWith('packages/workouts-core/') || path.startsWith('packages/shared-components-app/')) return 'cards'
    return null
  }
  if (repo === 'mastra') {
    if (/^packages\/nxt-[^/]+-script\//.test(path)) return 'script'
    if (path.startsWith('apps/nxt-agents/')) return 'mastra'
    if (path.startsWith('specs/') && path.endsWith('.skill')) return 'skill'
    return null
  }
  if (path.startsWith('skills/') || path.startsWith('evaluations/') || path.startsWith('dist/')) return 'skill'
  return null
}

/** Um item por lugar com os arquivos que o trabalho mexeu lá. */
export function filesImpact(changes: { repo: RepoKey; files: DiffFile[] }[]): Impact[] {
  const by = new Map<ImpactPlace, string[]>()
  for (const c of changes)
    for (const f of c.files) {
      const place = placeOfFile(c.repo, f.path)
      if (place) by.set(place, [...(by.get(place) ?? []), f.path])
    }
  return [...by.entries()].map(([place, files]) => ({
    place,
    label: `${PLACE_LABEL[place]}: ${files.length} arquivo(s) alterado(s)`,
    state: 'done' as const,
    note: files.slice(0, 2).map((p) => p.split('/').slice(-2).join('/')).join(', ') + (files.length > 2 ? '…' : ''),
  }))
}

/** Itens e bloqueios das perguntas que o trabalho mexe (`change` vs a main). */
export function pairingImpact(compared: Question[]): { impact: Impact[]; blockers: string[] } {
  const impact: Impact[] = []
  const blockers: string[] = []
  for (const q of compared) {
    if (!q.change) continue
    if (q.change === 'removed') {
      impact.push({ place: 'anamnese', label: `Pergunta “${q.title}” removida`, state: 'done' })
      continue
    }
    const what = q.change === 'added' ? 'nova' : q.options.some((o) => o.change) ? 'opções mudaram' : 'alterada'
    for (const [surface, cell] of Object.entries(q.surfaces) as [Surface, Question['surfaces'][Surface]][]) {
      const place = SURFACE_PLACE[surface]
      const label = `“${q.title}” (${what}) — ${PLACE_LABEL[place]}`
      if (cell.state === 'diff') {
        impact.push({ place, label, state: 'todo', note: cell.text })
        blockers.push(`${PLACE_LABEL[place]} desencontrado em “${q.title}”: ${cell.text}`)
      } else if (cell.state === 'missing') impact.push({ place, label, state: 'todo', note: cell.text })
      else if (cell.state === 'n/a') impact.push({ place, label, state: 'n/a', note: cell.text })
      else impact.push({ place, label, state: 'done', note: cell.text })
    }
  }
  return { impact, blockers }
}

type Cached = { key: string; value: Promise<Question[]> }
const cache = new Map<string, Cached>()

/** `questions()` com cache pela versão (sha + sujeira de cada raiz): a extração custa segundos. */
function cachedQuestions(product: ProductId, roots: Roots, version: string): Promise<Question[]> {
  const id = `${product}|${roots.app}|${roots.mastra}`
  const hit = cache.get(id)
  if (hit && hit.key === version) return hit.value
  const value = questions(product, roots)
  value.catch(() => cache.delete(id))
  cache.set(id, { key: version, value })
  return value
}

export interface PairingInput {
  product: ProductId
  main: Roots
  work: Roots
  mainVersion: string
  workVersion: string
}

/**
 * Pareamento da versão do trabalho contra a main. Se a extração falha, o trabalho
 * fica bloqueado com o motivo (não dá para provar que os lugares batem).
 */
export async function pairing(i: PairingInput): Promise<{ impact: Impact[]; blockers: string[] }> {
  try {
    const [base, work] = await Promise.all([cachedQuestions(i.product, i.main, i.mainVersion), cachedQuestions(i.product, i.work, i.workVersion)])
    return pairingImpact(compareQuestions(base, work))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      impact: [{ place: 'anamnese', label: 'Pareamento das perguntas não conferido', state: 'todo', note: msg.slice(0, 200) }],
      blockers: [`Não consegui conferir o pareamento das perguntas na versão do trabalho: ${msg.slice(0, 200)}`],
    }
  }
}
