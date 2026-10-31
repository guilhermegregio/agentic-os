import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import type { Context, Hono } from 'hono'
import { open } from '../access/access.js'

/**
 * Web buildado (`web/dist`) servido pela própria API — origem única para o uso via
 * `tailscale serve`. Arquivo que existe → ele mesmo (`assets/` com hash: cache longo;
 * o resto, sem cache); rota do app → `index.html` (fallback de SPA, sem cache). `/api/*`
 * sem rota → 404 JSON; `/assets/*` que não existe → 404 (nunca HTML no lugar de JS).
 * O proxy `/preview/<id>/*` é rota da feature preview, registrada antes.
 */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable'
export const CACHE_NONE = 'no-cache'

/** `web/dist` existe com `index.html`? */
export const hasWebDist = (dir: string | null | undefined): dir is string => !!dir && existsSync(join(dir, 'index.html'))

/** Arquivo de `dir` para o caminho do pedido, sem sair de `dir`; `null` se não houver. */
function fileFor(dir: string, path: string): string | null {
  let rel: string
  try {
    rel = decodeURIComponent(path)
  } catch {
    return null
  }
  if (rel.includes('\0')) return null
  const file = resolve(dir, `.${rel}`)
  if (file !== dir && !file.startsWith(dir + sep)) return null
  try {
    return statSync(file).isFile() ? file : null
  } catch {
    return null
  }
}

async function send(c: Context, file: string, cache: string) {
  const body = await readFile(file)
  const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
  const headers = { 'content-type': type, 'cache-control': cache, 'content-length': String(body.length) }
  return new Response(c.req.method === 'HEAD' ? null : new Uint8Array(body), { status: 200, headers })
}

/** Registra o web de `distDir` (por último: as rotas das features vêm antes). */
export function registerWeb(app: Hono, distDir: string): void {
  const dir = resolve(distDir)
  const index = join(dir, 'index.html')
  app.get('*', open('public'), async (c) => {
    const path = c.req.path
    if (path === '/api' || path.startsWith('/api/')) return c.json({ error: `rota não encontrada: ${c.req.method} ${path}` }, 404)
    const file = path.endsWith('/') ? null : fileFor(dir, path)
    if (file) return send(c, file, file.startsWith(join(dir, 'assets') + sep) ? CACHE_IMMUTABLE : CACHE_NONE)
    if (path.startsWith('/assets/')) return c.json({ error: `arquivo não encontrado: ${path}` }, 404)
    return send(c, index, CACHE_NONE)
  })
}
