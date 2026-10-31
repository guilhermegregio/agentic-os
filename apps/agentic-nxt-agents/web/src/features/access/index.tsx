import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { isMock } from '~/lib/http'
import { AccessPage } from './AccessPage'
import { LoginPage } from './LoginPage'

// Protótipo: Acessos só existe no mock (o server ainda não tem `/api/access/*`).
export const nav: NavItem[] = isMock() ? [{ to: '/acessos', label: 'Acessos', icon: '⚿', group: 'Admin', cap: 'acessos:gerenciar' }] : []

export const routes: RouteObject[] = [
  { path: 'entrar', element: <LoginPage />, handle: { bare: true } },
  { path: 'acessos', element: <AccessPage /> },
]
