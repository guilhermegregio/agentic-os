import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { SyncPage } from './SyncPage'

export const nav: NavItem[] = [{ to: '/sync', label: 'Sync', icon: '⇄' }]

export const routes: RouteObject[] = [{ path: 'sync', element: <SyncPage /> }]
