import type { Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { AppContext } from '../boot/context.js'
import { accessOf, need } from '../access/access.js'
import { depsFrom } from '../works/routes.js'
import { WorksService, WorkError } from '../works/service.js'
import { deployEnabled, mastraSshHost, realRecipes } from './recipes.js'
import { DeployError, DeployService, type Who } from './service.js'

/**
 * Feature Publicar: a pessoa (admin) publica pela tela um trabalho em "Pronto p/ produção";
 * o servidor executa a receita fixa do repo. Capacidades:
 * - ver a receita e o log: `ver`;
 * - dry-run: `trabalhos:operar` (admin e o papel operador; validador e leitura não);
 * - publicar e desfazer: `deploy` (só o papel admin; avulso nunca recebe `deploy`).
 * Desligado sem `NXTAG_DEPLOY=1` (403 "publicar está desligado neste servidor").
 */

const fail = (c: Context, e: unknown) => {
  if (e instanceof DeployError || e instanceof WorkError) return c.json({ error: e.message, ...e.extra }, e.status)
  console.error('deploy:', e)
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
}

const body = async <T>(c: Context): Promise<T> => (await c.req.json().catch(() => ({}))) as T

/** Quem está publicando e de onde (para a auditoria). */
function whoOf(c: Context): Who {
  const p = accessOf(c)?.mw.principal(c)
  if (!p) return { id: null, name: 'sem controle de acesso', role: null, from: null }
  return { id: p.id, name: p.name, role: p.role, from: p.from }
}

export function mount(app: Hono, svc: DeployService): void {
  // `enforced`: o servidor confere capacidade (sempre no boot real; o e2e monta sem acesso)
  app.get('/api/deploy/status', need('ver'), (c) => c.json({ ...svc.status(), enforced: !!accessOf(c) }))

  app.get('/api/works/:id/publish/plan', need('ver'), async (c) => {
    try {
      return c.json({ ...(await svc.plan(c.req.param('id'))), enforced: !!accessOf(c) })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/publish/dry-run', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await svc.dryRun(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/publish/run', need('deploy'), async (c) => {
    try {
      const { confirm } = await body<{ confirm?: unknown }>(c)
      return c.json(await svc.run(c.req.param('id'), confirm, whoOf(c)), 202)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/publish/rollback', need('deploy'), async (c) => {
    try {
      return c.json(await svc.rollback(c.req.param('id'), whoOf(c)), 202)
    } catch (e) {
      return fail(c, e)
    }
  })

  // Log ao vivo do último run do trabalho: replay (a partir de `?from=<seq>`) + o vivo; termina no fim do run.
  app.get('/api/works/:id/publish/events', need('ver'), (c) => {
    const run = svc.runFor(c.req.param('id'))
    const from = Number(c.req.query('from') ?? 0) || 0
    return streamSSE(c, async (stream) => {
      if (!run) {
        await stream.writeSSE({ event: 'idle', data: '{}' })
        return
      }
      const write = (event: string, data: unknown) => stream.writeSSE({ event, data: JSON.stringify(data) })
      // assina antes do replay e serializa as escritas: nada se perde nem repete (dedupe por seq)
      let last = from
      let chain: Promise<unknown> = Promise.resolve()
      let end = () => {}
      const finished = new Promise<void>((resolve) => (end = resolve))
      const send = (e: (typeof run.events)[number]) =>
        (chain = chain.then(async () => {
          if (e.seq <= last) return
          last = e.seq
          await write('log', e)
        }))
      const close = () => (chain = chain.then(() => write('done', svc.runView(run))).finally(() => end()))
      const unsub = svc.subscribe(run.id, (e) => {
        void send(e)
        if (e.kind === 'end') setTimeout(() => void close(), 0)
      })
      chain = chain.then(() => write('run', svc.runView(run)))
      for (const e of run.events) void send(e)
      if (run.state !== 'running') void close()
      const ping = setInterval(() => void stream.writeSSE({ event: 'ping', data: '' }), 15_000)
      await new Promise<void>((resolve) => {
        void finished.then(resolve)
        stream.onAbort(() => resolve())
        c.req.raw.signal.addEventListener('abort', () => resolve())
      })
      clearInterval(ping)
      unsub()
    })
  })
}

export function register(app: Hono, ctx: AppContext): void {
  const audit = ctx.access?.audit
  mount(
    app,
    new DeployService({
      works: new WorksService(depsFrom(ctx)),
      roots: ctx.roots,
      recipes: realRecipes({ mastraSshHost: mastraSshHost() }),
      enabled: () => deployEnabled(),
      dataDir: ctx.dataDir,
      ...(audit ? { audit: (e) => void audit.log(e) } : {}),
    }),
  )
}
