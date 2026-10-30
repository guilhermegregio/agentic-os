import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { PRODUCTS, type ProductId } from '~/lib/types'
import { HomePage } from './HomePage'
import { ProductPage } from './ProductPage'

export const nav: NavItem[] = [
  { to: '/', label: 'Início', icon: '⌂', end: true },
  ...(Object.keys(PRODUCTS) as ProductId[]).map((id) => ({ to: `/products/${id}`, label: PRODUCTS[id].short, icon: PRODUCTS[id].icon, group: 'Produtos' })),
]

export const routes: RouteObject[] = [
  { index: true, element: <HomePage /> },
  { path: 'products/:id', element: <ProductPage /> },
]
