import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { AccessPage } from './AccessPage'
import { LoginPage } from './LoginPage'

// "Acessos" só aparece no menu com `acessos:gerenciar` (o Shell filtra por `cap`); aberta
// direto sem a capacidade, a tela mostra o motivo. `/access` é apelido de `/acessos`.
export const nav: NavItem[] = [{ to: '/acessos', label: 'Acessos', icon: '⚿', group: 'Admin', cap: 'acessos:gerenciar' }]

export const routes: RouteObject[] = [
  { path: 'entrar', element: <LoginPage />, handle: { bare: true } },
  { path: 'acessos', element: <AccessPage /> },
  { path: 'access', element: <AccessPage /> },
]
