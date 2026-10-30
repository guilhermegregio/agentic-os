import { Hono } from 'hono'
import { timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AppContext, RegisterFeature } from './context.js'

/**
 * Features de `server/`: cada pasta (fora `boot`, `_*` e `.*`) com `routes.ts`, em
 * ordem alfabética.
 */
export async function discoverFeatures(serverDir: string): Promise<{ name: string; file: string }[]> {
  const entries = await readdir(serverDir, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((e) => e.isDirectory() && e.name !== 'boot' && !/^[_.]/.test(e.name))
    .map((e) => ({ name: e.name, file: join(serverDir, e.name, 'routes.ts') }))
    .filter((f) => existsSync(f.file))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Comparação em tempo constante do token (header `x-nxtag-token` ou `?token=`). */
const tokenOk = (expected: string, given: string | undefined) => {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export interface CreateAppOptions {
  /** Onde procurar as features (default: `server/`). */
  featuresDir: string
  /** Token exigido em `/api/*`; sem ele, a API fica aberta (só no loopback — ver `assertSafeHost`). */
  token?: string
}

/** Monta o Hono: auth por token, `/api/health` e o `register(app, ctx)` de cada feature. */
export async function createApp(ctx: AppContext, opts: CreateAppOptions): Promise<{ app: Hono; features: string[] }> {
  const app = new Hono()
  const token = opts.token
  if (token)
    app.use('/api/*', async (c, next) => {
      if (!tokenOk(token, c.req.header('x-nxtag-token')) && !tokenOk(token, c.req.query('token'))) return c.json({ error: 'não autorizado' }, 401)
      await next()
    })

  const features: string[] = []
  app.get('/api/health', (c) => c.json({ ok: true, features, roots: ctx.roots, dataDir: ctx.dataDir }))

  for (const f of await discoverFeatures(opts.featuresDir)) {
    const mod = (await import(pathToFileURL(f.file).href)) as { register?: RegisterFeature }
    if (typeof mod.register !== 'function') throw new Error(`feature ${f.name}: ${f.file} não exporta register(app, ctx)`)
    await mod.register(app, ctx)
    features.push(f.name)
  }
  return { app, features }
}
