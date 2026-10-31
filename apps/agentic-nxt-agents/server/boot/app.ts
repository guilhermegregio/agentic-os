import { Hono } from 'hono'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createAccess, need, routesWithoutCap, type AppAccess } from '../access/access.js'
import type { Role } from '../access/caps.js'
import type { AppContext, RegisterFeature } from './context.js'
import { hasWebDist, registerWeb } from './web.js'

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

export interface CreateAppOptions {
  /** Onde procurar as features (default: `server/`). */
  featuresDir: string
  /** `NXTAG_TOKEN` (legado): vale como admin (`env`). Usado só se `ctx.access` não vier pronto. */
  token?: string
  /** Papel do loopback de verdade sem token (default `operador`; `null` = precisa de token). Usado só se `ctx.access` não vier pronto. */
  loopbackRole?: Role | null
  /** `web/dist` para servir o web na mesma porta (origem única); sem o `index.html` lá, só a API. */
  webDist?: string | null
}

/**
 * Monta o Hono: acesso por token com capacidades em `/api/*`, `/api/health` e o
 * `register(app, ctx)` de cada feature. Toda rota declara a capacidade (`need`) ou que
 * é aberta (`open`); uma rota sem declaração derruba o boot. Com `webDist` buildado, o
 * web vem por último (estáticos + fallback de SPA).
 */
export async function createApp(base: AppContext, opts: CreateAppOptions): Promise<{ app: Hono; features: string[]; access: AppAccess }> {
  const app = new Hono()
  const access = base.access ?? createAccess({ dataDir: base.dataDir, envToken: opts.token, loopbackRole: opts.loopbackRole === undefined ? 'operador' : opts.loopbackRole })
  const ctx: AppContext = { ...base, access }
  access.install(app)

  const features: string[] = []
  app.get('/api/health', need('ver'), (c) => c.json({ ok: true, features, roots: ctx.roots, dataDir: ctx.dataDir }))

  for (const f of await discoverFeatures(opts.featuresDir)) {
    const mod = (await import(pathToFileURL(f.file).href)) as { register?: RegisterFeature }
    if (typeof mod.register !== 'function') throw new Error(`feature ${f.name}: ${f.file} não exporta register(app, ctx)`)
    await mod.register(app, ctx)
    features.push(f.name)
  }
  if (hasWebDist(opts.webDist)) registerWeb(app, opts.webDist)
  const missing = routesWithoutCap(app)
  if (missing.length) throw new Error(`rotas sem capacidade declarada (use need(cap) ou open(...)): ${missing.join(', ')}`)
  return { app, features, access }
}
