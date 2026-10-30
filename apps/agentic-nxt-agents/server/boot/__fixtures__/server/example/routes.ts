import type { Hono } from 'hono'
import type { AppContext } from '../../../context.js'

/** Feature de exemplo: prova que o boot descobre `server/<feature>/routes.ts` sozinho. */
export function register(app: Hono, ctx: AppContext) {
  app.get('/api/example', (c) => c.json({ feature: 'example', dataDir: ctx.dataDir }))
}
