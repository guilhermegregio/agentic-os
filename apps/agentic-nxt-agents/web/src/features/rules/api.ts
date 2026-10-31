// Regras do gerador (`GET /api/products/:id/rules`, só leitura) e catálogo do app.
// "Mudar regras", "consolidar regras" e "abrir trabalho para alinhar" sempre abrem um
// trabalho `regras` (o servidor valida contra a main e nunca grava nos repos).
import { post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { changeSetMock } from './changes.mock'
import { catalogMock, rulesMock } from './mock'
import { draftMock } from './new-product.mock'
import type { BaseFamily, CatalogExercise, ChangeSetPreview, DraftView, RuleChange, RulesView } from './types'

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

/**
 * "Mudar regras" com anexos: abre o trabalho `regras` sem change-set — o assistente lê os
 * anexos e manda uma proposta item a item (com a origem), que você aceita ou corrige no
 * trabalho. As mudanças marcadas na tela vão junto, como parte do pedido.
 */
export const openRulesWorkFromAttachments = (input: { product: ProductId; generator: string; label: string; hasSource: boolean; changes: RuleChange[]; text: string; attachments: string[] }) =>
  post<{ id?: string; workId?: string }>(
    '/api/works',
    {
      product: input.product,
      kind: 'regras',
      title: `Regras ${input.label}: proposta a partir de ${input.attachments.length} anexo(s)`,
      about: `mudar:${input.generator}`,
      text: input.text || `Mudar as regras de ${input.label} conforme os anexos.`,
      attachments: input.attachments,
      rules: { generator: input.generator, changes: input.changes, mode: 'mudar', hasSource: input.hasSource },
    },
    () => ({ workId: 'w-020' }),
  )

// --- Produto novo: rascunho (prompt e/ou anexos) → regras propostas → trabalho novo-produto ---

export type DraftInfo = { name?: string; slug?: string; modality?: string; baseFamily?: BaseFamily }

/** Abre o rascunho (sem worktree; não aparece em Trabalhos nem no Início). `names`: só para o mock. */
export const createDraft = (input: { text: string; attachments: string[] } & DraftInfo, names: string[] = []) =>
  post<{ draftId: string }>('/api/products/drafts', { ...input, ...(input.attachments.length ? {} : { attachments: undefined }) }, () => draftMock.create(input, names))

export const getDraft = (id: string) => request<DraftView>(`/api/products/drafts/${id}`, () => draftMock.get(id))

/** "Pedir correções" das regras propostas: o texto vai ao assistente do rascunho. */
export const reviseDraft = (id: string, text: string) => post<DraftView>(`/api/products/drafts/${id}/revise`, { text }, () => draftMock.revise(id, text))

/** "Aceitar e abrir trabalho": nome, slug, modalidade e família base são obrigatórios. */
export const acceptDraft = (id: string, info: DraftInfo) => post<{ workId: string }>(`/api/products/drafts/${id}/accept`, info, () => draftMock.accept(id))
