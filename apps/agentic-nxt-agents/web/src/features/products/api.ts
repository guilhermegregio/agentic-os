import { post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { product, productIds } from './mock'
import type { InProgressProduct, Product, ProductListItem, RunTestsResponse } from './types'

/** Mock: um produto nascendo no trabalho `novo-produto` w-021. */
const kettlebell: InProgressProduct = {
  id: 'kettlebell-home',
  name: 'Kettlebell em Casa',
  icon: '🆕',
  description: 'Produto novo · Musculação em casa: nasce no trabalho w-021.',
  appPaths: ['/plan/kettlebell-home'],
  generatorSummary: 'a partir de nxt-lift',
  status: 'em-andamento',
  workId: 'w-021',
  works: [{ id: 'w-021', title: 'Produto novo: Kettlebell em Casa', step: 2, status: 'waiting-human' }],
}

export const listProducts = () =>
  request<ProductListItem[]>('/api/products', () => [
    ...productIds.map((id) => {
      const { flow: _f, generators: _g, scenarios: _s, tests: _t, ...summary } = product(id)
      return { ...summary, status: 'no-ar' as const }
    }),
    kettlebell,
  ])

export const getProduct = (id: ProductId, workId?: string) => request<Product>(`/api/products/${id}${workId ? `?workId=${encodeURIComponent(workId)}` : ''}`, () => product(id))

/** "Gerar todos": os cenários do produto no Lab, no ar × trabalho com `workId`, numa semana ou no ciclo inteiro. */
export const runTests = (id: ProductId, workId?: string, weeks?: { semanas: number[]; cycle?: boolean }) =>
  post<RunTestsResponse>(`/api/products/${id}/tests/run`, { ...(workId ? { workId } : {}), ...(weeks ?? {}) }, () => ({ runIds: [], scripts: [], skipped: [], ...(workId ? { workId } : {}) }))
