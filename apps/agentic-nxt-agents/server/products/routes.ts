// Feature Produtos: Início (um card por produto) e a página do produto. HYROX não entra
// (não tem gerador). Lê a main dos repos NXT, os trabalhos pela API de Trabalhos e os
// runs gravados pelo Lab.
import type { Hono } from 'hono'
import { PRODUCT_IDS, simulate, type ProductId } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { ttlCache } from '../sync/cache.js'
import { worksClient } from '../sync/works.js'
import { buildProducts, summaryOf } from './build.js'
import { readRuns } from './tests.js'

const CACHE_MS = 30_000

export function register(app: Hono, ctx: AppContext) {
  const cache = ttlCache(CACHE_MS)
  const works = worksClient(app, ctx, cache)

  const all = () =>
    cache.get('products', async () => {
      const [open, runs] = await Promise.all([works.openWithChanges(), readRuns(ctx.dataDir)])
      return buildProducts({ roots: ctx.roots, works: open, runs })
    })
  const one = async (id: string) => (PRODUCT_IDS.includes(id as ProductId) ? (await all()).find((p) => p.id === id) : undefined)

  app.get('/api/products', async (c) => c.json((await all()).map(summaryOf)))

  app.get('/api/products/:id', async (c) => {
    const p = await one(c.req.param('id'))
    return p ? c.json(p) : c.json({ error: `produto desconhecido: ${c.req.param('id')}` }, 404)
  })

  /** Caminho de um cenário no fluxo do produto: `{ scenario }` (id pronto) ou `{ answers, flags }`. */
  app.post('/api/products/:id/simulate', async (c) => {
    const p = await one(c.req.param('id'))
    if (!p) return c.json({ error: `produto desconhecido: ${c.req.param('id')}` }, 404)
    const body = (await c.req.json().catch(() => ({}))) as { scenario?: string; answers?: Record<string, string | string[]>; flags?: { includeWarmup?: boolean; includeMobility?: boolean } }
    const s = body.scenario ? p.scenarios.find((x) => x.id === body.scenario) : { answers: body.answers ?? {}, flags: body.flags ?? {} }
    if (!s) return c.json({ error: `cenário desconhecido: ${body.scenario}` }, 404)
    return c.json(simulate(p.flow, s.answers, s.flags))
  })
}
