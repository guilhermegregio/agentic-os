import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { PublishPage } from './PublishPage'
import { WorkDetailPage } from './WorkDetailPage'
import { WorksPage } from './WorksPage'

export const nav: NavItem[] = [{ to: '/works', label: 'Trabalhos', icon: '◧' }]

export const routes: RouteObject[] = [
  { path: 'works', element: <WorksPage /> },
  { path: 'works/:id', element: <WorkDetailPage /> },
  { path: 'works/:id/publicar', element: <PublishPage /> },
]
