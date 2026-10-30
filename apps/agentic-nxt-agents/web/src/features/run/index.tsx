import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { RunPage } from './RunPage'

// O nav aponta para o run mais recente; a lista de runs vive no histórico do Lab.
export const nav: NavItem[] = [{ to: '/runs/run-0142', label: 'Run', icon: '▶', hint: 'último' }]

export const routes: RouteObject[] = [{ path: 'runs/:id', element: <RunPage /> }]
