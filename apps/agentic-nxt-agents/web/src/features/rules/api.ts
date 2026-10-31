// Regras, planilhas e mudanças. No real: rotas `/api/products/:id/rules|sheets` do server
// (lêem skill, script, planilha e validador e montam os selos). Aqui só o contrato + mock.
import { post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { catalogMock, rulesMock } from './mock'
import { changeSetMock, newProductMock, recognizeMock, sheetMock, sheetsMock, uploadMock } from './sheets.mock'
import type { CatalogExercise, ChangeSetPreview, NewProductPlan, ProductRules, Recognition, RuleChange, Sheet, SheetsReport, UploadAnalysis } from './types'

export const getRules = (product: ProductId, generator?: string) =>
  request<ProductRules>(`/api/products/${product}/rules${generator ? `?generator=${encodeURIComponent(generator)}` : ''}`, () => rulesMock(product, generator))

export const getExerciseCatalog = () => request<CatalogExercise[]>('/api/catalog/exercises', () => catalogMock)

/** Resumo do change-set e os arquivos (cópias) que o trabalho vai tocar. Nada é salvo aqui. */
export const previewChanges = (product: ProductId, generator: string, changes: RuleChange[]) =>
  post<ChangeSetPreview>(`/api/products/${product}/rules/preview`, { generator, changes }, () => changeSetMock(generator, changes))

/** Abre um trabalho (worktrees + plano) com essa mudança. Nunca grava na main. */
export const openRulesWork = (product: ProductId, generator: string, changes: RuleChange[], note?: string) =>
  post<{ workId: string }>(`/api/works`, { product, kind: 'regras', about: `regras:${generator}`, changes, text: note ?? '' }, () => ({ workId: 'w-017' }))

export const getSheets = (product: ProductId) => request<SheetsReport>(`/api/products/${product}/sheets`, () => sheetsMock(product))

export const getSheet = (id: string) => request<Sheet>(`/api/sheets/${encodeURIComponent(id)}`, () => sheetMock(id))

export const acceptDiff = (product: ProductId, diffId: string, reason: string) =>
  post<{ ok: true }>(`/api/products/${product}/sheets/diffs/${diffId}/accept`, { reason }, () => ({ ok: true as const }))

export const alignDiffs = (product: ProductId, diffIds: string[]) =>
  post<{ workId: string }>(`/api/works`, { product, kind: 'regras', about: 'planilha×implementado', diffIds, text: '' }, () => ({ workId: 'w-019' }))

/** Sobe um xlsx para o produto e compara com a planilha ativa e com o implementado. */
export const uploadSheet = (product: ProductId, file: { name: string }) =>
  post<UploadAnalysis>(`/api/products/${product}/sheets/upload`, { file: file.name }, () => uploadMock(product, file.name))

export const recognizeSheet = (file: { name: string }) => post<Recognition>('/api/products/recognize', { file: file.name }, () => recognizeMock(file.name))

export const createProductFromSheet = (input: { file: string; name: string; slug: string; modality: string; family: string }) =>
  post<NewProductPlan>('/api/works', { kind: 'novo-produto', ...input }, () => newProductMock(input.slug))

export const openSheetWork = (product: ProductId, file: string) =>
  post<{ workId: string }>('/api/works', { product, kind: 'regras', about: `planilha:${file}`, text: '' }, () => ({ workId: 'w-020' }))
