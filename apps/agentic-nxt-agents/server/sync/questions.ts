// Perguntas da anamnese de um produto na versão pedida: "no ar" (main) ou a de um
// trabalho, comparada com a main (opções e perguntas novas/removidas).
import { compareQuestions, PRODUCTS, questions, type ProductId, type Question, type Roots } from '@agentic-os/nxt-domain'
import type { TtlCache } from './cache.js'
import { touches, type WorkChanges, type WorkRef, type WorksClient } from './works.js'

export type Version = string

export interface QuestionsReport {
  product: ProductId
  version: Version
  questions: Question[]
  /** Main + trabalhos do produto que mexem em anamnese, preferências, resumo ou zod. */
  versions: { id: Version; label: string }[]
}

/** Onde as perguntas vivem: anamnese-core, preferências (plan-core + white-label), resumo do plano e o zod/mapper do Mastra. */
export function questionPaths(product: ProductId) {
  const m = PRODUCTS[product].mastra
  return {
    app: ['packages/anamnese-core', 'packages/plan-core', 'apps/white-label/src/plan', 'apps/white-label/src/app/(app)/plan'],
    mastra: [...new Set([m.schemaFile, m.mapperFile])],
  }
}

export const touchesQuestions = (product: ProductId, changes: WorkChanges) => {
  const p = questionPaths(product)
  return touches(changes, 'app', p.app) || touches(changes, 'mastra', p.mastra)
}

/** Trabalhos em aberto do produto que mudam alguma pergunta (ou são de anamnese). */
export async function questionVersions(product: ProductId, works: WorksClient): Promise<{ work: WorkRef; label: string }[]> {
  const open = (await works.openWithChanges()).filter(({ work }) => !work.product || work.product === product)
  return open.filter(({ work, changes }) => work.kind === 'anamnese' || touchesQuestions(product, changes)).map(({ work }) => ({ work, label: `${work.id} · ${work.title}` }))
}

export async function questionsReport(product: ProductId, version: Version, deps: { roots: Roots; works: WorksClient; cache: TtlCache }): Promise<QuestionsReport | null> {
  const main = () => deps.cache.get(`questions:main:${product}`, () => questions(product, deps.roots))
  const versions = await questionVersions(product, deps.works)
  const list = [{ id: 'main', label: 'no ar (main)' }, ...versions.map((v) => ({ id: v.work.id, label: v.label }))]
  if (version === 'main') return { product, version, questions: await main(), versions: list }

  const work = versions.find((v) => v.work.id === version)?.work ?? (await deps.works.get(version))
  if (!work) return null
  const roots = await deps.works.roots(work)
  const [base, mine] = await Promise.all([main(), deps.cache.get(`questions:${work.id}:${product}`, () => questions(product, roots))])
  if (!list.some((v) => v.id === work.id)) list.push({ id: work.id, label: `${work.id} · ${work.title}` })
  return { product, version, questions: compareQuestions(base, mine), versions: list }
}
