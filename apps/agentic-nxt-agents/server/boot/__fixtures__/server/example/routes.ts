import type { Hono } from 'hono'
import { need } from '../../../../access/access.js'
import type { AppContext } from '../../../context.js'

/** Feature de exemplo: prova que o boot descobre `server/<feature>/routes.ts` sozinho. */
export function register(app: Hono, ctx: AppContext) {
  app.get('/api/example', need('ver'), (c) => c.json({ feature: 'example', dataDir: ctx.dataDir }))
  app.post('/api/example', need('trabalhos:criar'), (c) => c.json({ created: true }, 201))
}
