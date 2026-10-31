// Regras do gerador (`GET /api/products/:id/rules`, só leitura) e catálogo do app.
// "Mudar regras" e "consolidar regras" sempre abrem trabalho; quem liga essas rotas ao
// servidor é a T06 (até lá, só no mock).
import { post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { changeSetMock } from './changes.mock'
import { catalogMock, rulesMock } from './mock'
import { newProductMock, recognizeMock } from './new-product.mock'
import type { CatalogExercise, ChangeSetPreview, NewProductPlan, Recognition, RuleChange, RulesView } from './types'

/** `root`: `main` (o que está no ar) ou o id de um trabalho (lê os worktrees dele). */
export const getRules = (product: ProductId, generator?: string, root?: string) => {
  const q = new URLSearchParams()
  if (generator) q.set('generator', generator)
  if (root && root !== 'main') q.set('root', root)
  const qs = q.toString()
  return request<RulesView>(`/api/products/${product}/rules${qs ? `?${qs}` : ''}`, () => rulesMock(product, generator))
}

export const getExerciseCatalog = () => request<CatalogExercise[]>('/api/catalog/exercises', () => catalogMock)

/** Resumo do change-set e os arquivos (cópias) que o trabalho vai tocar. Nada é salvo aqui. */
export const previewChanges = (product: ProductId, generator: string, changes: RuleChange[]) =>
  post<ChangeSetPreview>(`/api/products/${product}/rules/preview`, { generator, changes }, () => changeSetMock(generator, changes))

/** Abre um trabalho (worktrees + plano) com essa mudança. Nunca grava na main. */
export const openRulesWork = (product: ProductId, generator: string, changes: RuleChange[], note?: string) =>
  post<{ workId: string }>(`/api/works`, { product, kind: 'regras', about: `regras:${generator}`, changes, text: note ?? '' }, () => ({ workId: 'w-017' }))

// Produto novo: protótipo que a T07 refaz (anexos no lugar do fluxo de arquivo único).
export const recognizeSheet = (file: { name: string }) => post<Recognition>('/api/products/recognize', { file: file.name }, () => recognizeMock(file.name))

export const createProductFromSheet = (input: { file: string; name: string; slug: string; modality: string; family: string }) =>
  post<NewProductPlan>('/api/works', { kind: 'novo-produto', ...input }, () => newProductMock(input.slug))
