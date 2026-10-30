import type { RouteObject } from 'react-router'
import type { NavItem } from '~/app/Shell'
import { SyncPage } from './SyncPage'

// No nav fica só o link do rodapé; a visão do dia a dia é Produto → Perguntas.
export const nav: NavItem[] = []

export const routes: RouteObject[] = [{ path: 'sync', element: <SyncPage /> }]
