import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { CardsPreview } from './CardsPreview'
import { CyclePage } from './CyclePage'
import { RunPage } from './RunPage'

// O nav aponta para o run mais recente; a lista de runs vive no histórico do Lab.
export const nav: NavItem[] = [
  { to: '/runs/latest', label: 'Run', icon: '▶', hint: 'último' },
  { to: '/cycles/latest', label: 'Ciclo', icon: '⟳', hint: 'S1…SN' },
]

export const routes: RouteObject[] = [
  { path: 'runs/:id', element: <RunPage /> },
  { path: 'cycles/:id', element: <CyclePage /> },
  // iframe dos cards do worktree (Vite de preview): sem a moldura do Shell
  { path: 'preview/runs/:id', element: <CardsPreview />, handle: { bare: true } },
]
