import type { Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { store as sessionStore, type UiEvent } from '@agentic-os/agent-runtime'
import { worktrees } from '@agentic-os/devtools'
import type { AppContext } from '../boot/context.js'
import { deltaOf, messagesFromEvent } from '../operator/session.js'
import { DraftsService, playbookPath, type DraftInput } from './drafts.js'
import { WorkError, WorksService, type AskInput, type WorksDeps } from './service.js'
import { WorkStore } from './store.js'
import { OPERATOR_MODELS, type OperatorConfig } from './types.js'
import { OPERATOR_PERMISSION_MODES } from '../boot/config.js'
import { accessOf, need, OPERATOR_ID } from '../access/access.js'
import { planGateOf, planOf } from './plan.js'
import { humanTestsFrom } from './testing.js'

/**
 * Feature Trabalhos: lista/detalhe (passo derivado), "pedir ajuste" (com anexos),
 * preparo dos worktrees, conversa com o operador (SSE), proposta de regras a partir de
 * anexos, rascunho de produto novo (`/api/products/drafts`: o rascunho é um trabalho
 * que ainda não aparece), validar, marcar como no ar e encerrar.
 */

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost', '0.0.0.0', '::'])

/**
 * Um `WorkStore` por `dataDir`: Trabalhos e Publicar (feature `deploy`) leem e gravam o
 * mesmo `works.json` pelo mesmo cache e pela mesma fila de escrita.
 */
const stores = new Map<string, WorkStore>()
export function storeFor(dataDir: string): WorkStore {
  let s = stores.get(dataDir)
  if (!s) stores.set(dataDir, (s = new WorkStore(dataDir)))
  return s
}

/** Dependências reais a partir do contexto do boot. */
export function depsFrom(ctx: AppContext): WorksDeps {
  const store = storeFor(ctx.dataDir)
  const host = LOOPBACK.has(ctx.cfg.host) ? '127.0.0.1' : ctx.cfg.host
  return {
    store,
    roots: ctx.roots,
    kbVault: ctx.kb.vault,
    operatorName: ctx.cfg.operator,
    operator: {
      sessions: ctx.sessions,
      dataDir: ctx.dataDir,
      roots: ctx.roots,
      apiBase: `http://${host.includes(':') ? `[${host}]` : host}:${ctx.cfg.port}`,
      // o assistente chama a API como operador (nunca admin), mesmo com NXTAG_TOKEN definido
      token: ctx.access?.operatorToken ?? ctx.cfg.token,
      worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [],
      planGate: (id) => {
        const w = store.peek(id)
        return w && planGateOf(w)
      },
      permissionMode: ctx.cfg.permissionMode,
    },
    plans: async () => (await ctx.kb.harness.plans()).map((p) => ({ vault: p.vault, slug: p.slug, status: p.status, tasks: p.tasks })),
    activity: async (vault, slug) => (await ctx.kb.activity.activity(vault, slug))?.state,
    kbDev: (args) => ctx.kb.planops.kbDev(args),
    readEvents: (id) => sessionStore.readEvents(id, 0) as Promise<UiEvent[]>,
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    playbook: playbookPath(ctx.roots),
    humanTests: humanTestsFrom(ctx.dataDir),
  }
}

/** Pedido com anexos exige `anexos:enviar` (o texto sozinho não). */
const withAttachments = (b: { attachments?: unknown }) => Array.isArray(b.attachments) && b.attachments.length > 0
const lacks = (c: Context, cap: 'anexos:enviar' | 'regras:editar') => {
  const a = accessOf(c)
  return a && !a.mw.principal(c)?.caps.includes(cap) ? a.mw.forbidden(c, cap) : null
}

const fail = (c: Context, e: unknown) => {
  if (e instanceof WorkError) return c.json({ error: e.message, ...e.extra }, e.status)
  console.error('works:', e)
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
}

const body = async <T>(c: Context): Promise<T> => (await c.req.json().catch(() => ({}))) as T

export function mount(app: Hono, svc: WorksService): void {
  app.get('/api/works', need('ver'), async (c) => {
    try {
      return c.json(await svc.list({ status: c.req.query('status') || undefined, about: c.req.query('about') || undefined }))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works', need('trabalhos:criar'), async (c) => {
    try {
      const input = await body<AskInput>(c)
      // trabalho de regras também exige `regras:editar` (a feature Regras chama em processo, como interno)
      const noRules = input.kind === 'regras' ? lacks(c, 'regras:editar') : null
      if (noRules) return noRules
      const noAtt = withAttachments(input) ? lacks(c, 'anexos:enviar') : null
      if (noAtt) return noAtt
      return c.json(await svc.ask(input))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/works/:id', need('ver'), async (c) => {
    try {
      return c.json(await svc.detail(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/prepare', need('trabalhos:operar'), async (c) => {
    try {
      const { repos } = await body<{ repos: never[] }>(c)
      return c.json(await svc.prepare(c.req.param('id'), repos))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/session/messages', need('trabalhos:operar'), async (c) => {
    try {
      const b = await body<{ text?: string; attachments?: unknown }>(c)
      const noAtt = withAttachments(b) ? lacks(c, 'anexos:enviar') : null
      if (noAtt) return noAtt
      const staged = await svc.staged(b.attachments)
      const text = typeof b.text === 'string' ? b.text.trim() : ''
      if (!text && !staged.length) return c.json({ error: 'mensagem vazia' }, 400)
      return c.json(await svc.send(c.req.param('id'), text || 'Veja os anexos.', staged))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/session/interrupt', need('trabalhos:operar'), async (c) => {
    try {
      return c.json({ ok: await svc.interrupt(c.req.param('id')) })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/session/config', need('trabalhos:operar'), async (c) => {
    const b = await body<{ permissionMode?: string; model?: string }>(c)
    const cfg: OperatorConfig = {}
    if (b.permissionMode !== undefined) {
      if (!(OPERATOR_PERMISSION_MODES as readonly string[]).includes(b.permissionMode)) return c.json({ error: `permissionMode deve ser ${OPERATOR_PERMISSION_MODES.join(', ')}` }, 400)
      cfg.permissionMode = b.permissionMode as OperatorConfig['permissionMode']
    }
    if (b.model !== undefined) {
      if (!(OPERATOR_MODELS as readonly string[]).includes(b.model)) return c.json({ error: `model deve ser ${OPERATOR_MODELS.join(', ')}` }, 400)
      cfg.model = b.model as OperatorConfig['model']
    }
    if (!cfg.permissionMode && !cfg.model) return c.json({ error: 'informe permissionMode e/ou model' }, 400)
    try {
      return c.json(await svc.setOperatorConfig(c.req.param('id'), cfg))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/session/permissions/:pid', need('trabalhos:operar'), async (c) => {
    const { behavior } = await body<{ behavior?: string }>(c)
    if (behavior !== 'allow' && behavior !== 'deny') return c.json({ error: 'behavior deve ser allow ou deny' }, 400)
    const ok = svc.resolvePermission(c.req.param('id'), c.req.param('pid'), behavior)
    return ok ? c.json({ ok }) : c.json({ error: 'pedido de permissão não encontrado' }, 404)
  })

  // Conversa ao vivo da sessão atual: replay do que ela tem em memória + o vivo (o
// cliente deduplica pelo id). Sem sessão viva, ou quando ela fecha (ex.: reaberta
// no worktree), o stream termina e o EventSource reconecta na próxima.
  app.get('/api/works/:id/session/events', need('ver'), (c) => {
    const s = svc.liveSession(c.req.param('id'))
    return streamSSE(c, async (stream) => {
      if (!s) {
        await stream.writeSSE({ event: 'state', data: JSON.stringify({ state: 'idle' }) })
        return
      }
      const write = (event: string, data: unknown) => void stream.writeSSE({ event, data: JSON.stringify(data) })
      let end = () => {}
      const unsub = s.subscribe(0, (e) => {
        const delta = deltaOf(e)
        if (delta) return write('delta', { text: delta })
        if (e.kind === 'status') {
          if (['closed', 'error', 'handed-off'].includes(e.state)) return end()
          return write('state', { state: e.state === 'running' || e.state === 'queued' ? 'streaming' : 'idle' })
        }
        if (e.kind === 'permission_resolved') return write('permission', { id: e.id, behavior: e.behavior })
        for (const m of messagesFromEvent(e, s.id)) write('message', m)
      })
      write('state', { state: s.pendingPermissions().length ? 'waiting' : s.state === 'running' || s.state === 'queued' ? 'streaming' : 'idle' })
      const ping = setInterval(() => void stream.writeSSE({ event: 'ping', data: '' }), 15_000)
      await new Promise<void>((resolve) => {
        end = resolve
        stream.onAbort(() => resolve())
        c.req.raw.signal.addEventListener('abort', () => resolve())
      })
      clearInterval(ping)
      unsub()
    })
  })

  // proposta de mudança de regras (o operador manda; a pessoa revisa e decide)
  app.post('/api/works/:id/proposal', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await svc.propose(c.req.param('id'), await body(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/proposal/accept', need('regras:editar'), async (c) => {
    try {
      return c.json(await svc.acceptProposal(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/proposal/revise', need('trabalhos:operar'), async (c) => {
    try {
      const { text } = await body<{ text?: unknown }>(c)
      return c.json(await svc.reviseProposal(c.req.param('id'), typeof text === 'string' ? text : ''))
    } catch (e) {
      return fail(c, e)
    }
  })

  // plano para aprovar (todo trabalho): o operador manda e para; a pessoa aprova ou pede ajuste
  app.post('/api/works/:id/plan', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await svc.sendPlan(c.req.param('id'), await body(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  /** Quem decide o plano é a pessoa: o token do assistente não aprova nem pede ajuste do próprio plano. */
  const decider = (c: Context): { by?: string; denied?: Response } => {
    const p = accessOf(c)?.mw.principal(c)
    if (p?.id === OPERATOR_ID) return { denied: c.json({ error: 'quem aprova ou pede ajuste do plano é a pessoa, não o assistente' }, 403) }
    return p && p.via === 'token' ? { by: p.name } : {}
  }

  app.post('/api/works/:id/plan/approve', need('trabalhos:operar'), async (c) => {
    try {
      const d = decider(c)
      if (d.denied) return d.denied
      // regras com anexos: aprovar o plano é aceitar a proposta (continua exigindo regras:editar)
      const w = await svc.get(c.req.param('id'))
      const noRules = planOf(w).origin === 'proposal' ? lacks(c, 'regras:editar') : null
      if (noRules) return noRules
      return c.json(await svc.approvePlan(c.req.param('id'), d.by))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/plan/revise', need('trabalhos:operar'), async (c) => {
    try {
      const d = decider(c)
      if (d.denied) return d.denied
      const { text } = await body<{ text?: unknown }>(c)
      return c.json(await svc.revisePlan(c.req.param('id'), typeof text === 'string' ? text : ''))
    } catch (e) {
      return fail(c, e)
    }
  })

  // produto novo: rascunho → regras propostas → aceite (trabalho novo-produto)
  const drafts = new DraftsService(svc)
  app.post('/api/products/drafts', need('produtos:criar'), async (c) => {
    try {
      const input = await body<DraftInput>(c)
      const noAtt = withAttachments(input) ? lacks(c, 'anexos:enviar') : null
      if (noAtt) return noAtt
      return c.json(await drafts.create(input), 201)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/products/drafts/:id', need('ver'), async (c) => {
    try {
      return c.json(await drafts.view(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/products/drafts/:id/recognized', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await drafts.recognized(c.req.param('id'), await body(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/products/drafts/:id/rules', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await drafts.rules(c.req.param('id'), await body(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/products/drafts/:id/revise', need('produtos:criar'), async (c) => {
    try {
      const { text } = await body<{ text?: unknown }>(c)
      return c.json(await drafts.revise(c.req.param('id'), typeof text === 'string' ? text : ''))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/products/drafts/:id/accept', need('produtos:criar'), async (c) => {
    try {
      return c.json(await drafts.accept(c.req.param('id'), await body<DraftInput>(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/works/:id/validate', need('trabalhos:operar'), async (c) => {
    try {
      return c.json(await svc.validate(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  // "marcar como no ar" é do admin (o papel operador vê o botão travado com o motivo)
  app.post('/api/works/:id/publish', need('deploy'), async (c) => {
    try {
      return c.json(await svc.publish(c.req.param('id')))
    } catch (e) {
      return fail(c, e)
    }
  })

  // Encerrar: exige `{ confirm: "<id do trabalho>" }` — sem isso nada é removido.
  app.post('/api/works/:id/close', need('trabalhos:operar'), async (c) => {
    try {
      const b = await body<{ confirm?: string; force?: boolean }>(c)
      return c.json(await svc.close(c.req.param('id'), { confirm: b.confirm, force: b.force === true }))
    } catch (e) {
      return fail(c, e)
    }
  })
}

export function register(app: Hono, ctx: AppContext): void {
  mount(app, new WorksService(depsFrom(ctx)))
}
