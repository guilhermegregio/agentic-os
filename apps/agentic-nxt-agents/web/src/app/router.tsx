// Registro das rotas: cada feature exporta `routes` + `nav`; o shell só agrega.
import { createBrowserRouter, Navigate } from 'react-router'
import * as lab from '~/features/lab'
import * as quality from '~/features/quality'
import * as run from '~/features/run'
import * as sync from '~/features/sync'
import * as works from '~/features/works'
import { Shell } from './Shell'

const features = [works, sync, lab, run, quality]

export const nav = features.flatMap((f) => f.nav)

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Shell nav={nav} />,
    children: [{ index: true, element: <Navigate to="/works" replace /> }, ...features.flatMap((f) => f.routes)],
  },
])
