// Vocabulário da anamnese × Mastra e × preferências/resumo, a partir do pareamento das
// perguntas (que já importa as opções e introspecta o zod via `tsx`).
import type { Snapshot } from '../extract.js'
import { PRODUCT_IDS, PRODUCTS } from '../products.js'
import { questions, zodValues } from '../questions.js'
import type { Roots } from '../registry.js'
import type { DriftCheck, ProductId, Question } from '../types.js'

type Check = Omit<DriftCheck, 'checkedAt'>

export async function allQuestions(roots: Roots, snap: Snapshot): Promise<Record<ProductId, Question[]>> {
  const entries = await Promise.all(PRODUCT_IDS.map(async (p) => [p, await questions(p, roots, { snapshot: snap })] as const))
  return Object.fromEntries(entries) as Record<ProductId, Question[]>
}

/** Valores que só existem de um lado entre as opções da anamnese e o zod do Mastra. */
export function anamneseVocab(qs: Record<ProductId, Question[]>, snap: Snapshot): Check {
  const errors: string[] = []
  const infos: string[] = []
  const broken = new Set<ProductId>()
  for (const p of PRODUCT_IDS) {
    const shape = snap.mastra.schemas[PRODUCTS[p].mastra.schema]?.shape ?? {}
    for (const q of qs[p]) {
      const want = q.options.map((o) => o.value)
      const field = shape[q.key]
      const accepted = field ? zodValues(field) : null
      if (!want.length || !Array.isArray(accepted)) continue
      const onlyApp = want.filter((v) => !accepted.includes(v))
      const onlyMastra = accepted.filter((v) => !want.includes(v))
      if (onlyApp.length) {
        broken.add(p)
        errors.push(`${PRODUCTS[p].name} · ${q.key}: Mastra rejeita ${onlyApp.join(', ')} (só na anamnese)`)
      }
      if (onlyMastra.length) infos.push(`${PRODUCTS[p].name} · ${q.key}: só o Mastra aceita ${onlyMastra.join(', ')}`)
    }
  }
  return {
    id: 'anamnese-vocab',
    title: 'Anamnese do app × validação do Mastra',
    ok: errors.length === 0,
    summary: errors.length ? `${errors.length} pergunta(s) com opção que o Mastra rejeita — a geração falha` : 'Toda opção da anamnese é aceita pelo Mastra',
    details: [...errors, ...infos],
    ...(broken.size === 1 ? { product: [...broken][0] } : {}),
  }
}

/** Perguntas com preferências ou resumo do plano desencontrados da anamnese. */
export function preferencesVocab(qs: Record<ProductId, Question[]>): Check {
  const details: string[] = []
  const summaries: string[] = []
  const broken = new Set<ProductId>()
  for (const p of PRODUCT_IDS) {
    const bad = qs[p].filter((q) => q.surfaces.preferencias.state === 'diff' || q.surfaces.resumo.state === 'diff')
    for (const q of bad) {
      for (const s of ['preferencias', 'resumo'] as const) {
        const c = q.surfaces[s]
        if (c.state === 'diff') details.push(`${PRODUCTS[p].name} · ${q.key} (${s === 'preferencias' ? 'preferências' : 'resumo'}): ${c.text}${c.ref ? ` — ${c.ref}` : ''}`)
      }
    }
    const missing = qs[p].filter((q) => q.surfaces.preferencias.state === 'missing')
    if (missing.length) details.push(`${PRODUCTS[p].name}: ${missing.length} pergunta(s) não aparecem nas preferências (${missing.map((q) => q.key).join(', ')})`)
    if (bad.length) {
      broken.add(p)
      summaries.push(`${PRODUCTS[p].name}: ${bad.map((q) => q.key).join(', ')}`)
    }
  }
  return {
    id: 'preferences-vocab',
    title: 'Preferências do plano usam as mesmas opções da anamnese',
    ok: broken.size === 0,
    summary: broken.size ? `Desencontradas — ${summaries.join(' · ')}` : 'Preferências e resumo usam as opções da anamnese',
    details,
    ...(broken.size === 1 ? { product: [...broken][0] } : {}),
  }
}
