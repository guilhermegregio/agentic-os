import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { QualityPage } from './QualityPage'

export const nav: NavItem[] = [{ to: '/quality', label: 'Qualidade', icon: '◔' }]

export const routes: RouteObject[] = [{ path: 'quality', element: <QualityPage /> }]
