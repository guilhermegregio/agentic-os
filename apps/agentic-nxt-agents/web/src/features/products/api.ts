import { request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { product, productIds } from './mock'
import type { Product, ProductSummary } from './types'

export const listProducts = () =>
  request<ProductSummary[]>('/api/products', () =>
    productIds.map((id) => {
      const { flow: _f, generators: _g, scenarios: _s, tests: _t, ...summary } = product(id)
      return summary
    }),
  )

export const getProduct = (id: ProductId) => request<Product>(`/api/products/${id}`, () => product(id))
