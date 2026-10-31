import { post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { product, productIds } from './mock'
import type { Product, ProductSummary, RunTestsResponse } from './types'

export const listProducts = () =>
  request<ProductSummary[]>('/api/products', () =>
    productIds.map((id) => {
      const { flow: _f, generators: _g, scenarios: _s, tests: _t, ...summary } = product(id)
      return summary
    }),
  )

export const getProduct = (id: ProductId, workId?: string) => request<Product>(`/api/products/${id}${workId ? `?workId=${encodeURIComponent(workId)}` : ''}`, () => product(id))

/** "Gerar todos": os cenários do produto no Lab, no ar × trabalho com `workId`, numa semana ou no ciclo inteiro. */
export const runTests = (id: ProductId, workId?: string, weeks?: { semanas: number[]; cycle?: boolean }) =>
  post<RunTestsResponse>(`/api/products/${id}/tests/run`, { ...(workId ? { workId } : {}), ...(weeks ?? {}) }, () => ({ runIds: [], scripts: [], skipped: [], ...(workId ? { workId } : {}) }))
