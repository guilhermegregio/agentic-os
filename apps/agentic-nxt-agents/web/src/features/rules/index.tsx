import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { NewProductPage } from './NewProductPage'
import { RulesEditPage } from './RulesEditPage'

// Regras e Planilhas vivem como abas do produto (features/products); aqui só as telas próprias.
export const nav: NavItem[] = []

export const routes: RouteObject[] = [
  { path: 'products/new', element: <NewProductPage /> },
  { path: 'products/:id/rules/edit', element: <RulesEditPage /> },
]
