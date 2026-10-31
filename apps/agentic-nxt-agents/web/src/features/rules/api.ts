// Regras do gerador (`GET /api/products/:id/rules`, só leitura) e catálogo do app.
// "Mudar regras", "consolidar regras" e "abrir trabalho para alinhar" sempre abrem um
// trabalho `regras` (o servidor valida contra a main e nunca grava nos repos).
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

/** Abre um trabalho `regras` com essa mudança e o motivo. Recusa (400) se algum item foi recusado. Nunca grava na main. */
export const openRulesWork = (product: ProductId, generator: string, changes: RuleChange[], note?: string) =>
  post<{ workId: string }>(`/api/products/${product}/rules/works`, { generator, changes, text: note ?? '' }, () => ({ workId: 'w-017' }))

/** "Consolidar regras": trabalho para criar a fonte única a partir do script, com cada divergência para você decidir. */
export const consolidateRules = (product: ProductId, generator: string) =>
  post<{ workId: string }>(`/api/products/${product}/rules/consolidate`, { generator }, () => ({ workId: 'w-018' }))

/** "Abrir trabalho para alinhar": a regra (texto da linha), o valor de referência e as cópias fora. */
export const alignRule = (product: ProductId, generator: string, rule: string) =>
  post<{ workId: string }>(`/api/products/${product}/rules/align`, { generator, rule }, () => ({ workId: 'w-019' }))

// Produto novo: protótipo que a T07 refaz (anexos no lugar do fluxo de arquivo único).
export const recognizeSheet = (file: { name: string }) => post<Recognition>('/api/products/recognize', { file: file.name }, () => recognizeMock(file.name))

export const createProductFromSheet = (input: { file: string; name: string; slug: string; modality: string; family: string }) =>
  post<NewProductPlan>('/api/works', { kind: 'novo-produto', ...input }, () => newProductMock(input.slug))
