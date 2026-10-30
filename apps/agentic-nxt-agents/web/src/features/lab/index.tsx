import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { LabPage } from './LabPage'

export const nav: NavItem[] = [{ to: '/lab', label: 'Testar', icon: '⚗' }]

export const routes: RouteObject[] = [{ path: 'lab', element: <LabPage /> }]
