// Registro das rotas: cada feature exporta `routes` + `nav`; o shell só agrega.
import { createBrowserRouter } from 'react-router'
import * as access from '~/features/access'
import * as lab from '~/features/lab'
import * as products from '~/features/products'
import * as quality from '~/features/quality'
import * as rules from '~/features/rules'
import * as run from '~/features/run'
import * as sync from '~/features/sync'
import * as works from '~/features/works'
import { AccessProvider } from '~/components/access'
import { AssistantProvider } from '~/components/Assistant'
import { Shell } from './Shell'

const features = [products, rules, works, lab, run, quality, sync, access]

export const nav = features.flatMap((f) => f.nav)

export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <AccessProvider>
        <AssistantProvider>
          <Shell nav={nav} />
        </AssistantProvider>
      </AccessProvider>
    ),
    children: features.flatMap((f) => f.routes),
  },
])
