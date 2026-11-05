// Feature preview: os cards do run com os componentes da raiz certa do nxt-app-workout.
// Run de um trabalho com worktree do app → um Vite de preview do próprio web com
// `NXT_APP_ROOT=<worktree>`, como proc gerenciado (um por raiz, reaproveitado). O Vite
// fica em loopback com `base: /preview/<id>/` e a API faz proxy dele (origem única: o
// celular via tailnet nunca pede 127.0.0.1); a tela Run embute `/preview/<id>/…` num
// iframe. Sem worktree do app, os cards vêm do web principal (main) e nenhum proc sobe.
//
//   GET    /api/preview/cards?runId=   raiz dos cards do run (+ url relativa do preview, subindo se preciso)
//   GET    /api/preview/procs          previews vivos
//   DELETE /api/preview/procs/:id      encerra um preview
//   GET    /preview/<id>/*             proxy HTTP (sem HMR) para o Vite daquela raiz — exige `ver`
//
// Acesso do iframe: ele não manda o header do token. O `GET /api/preview/cards` (que a
// tela chama com o token) devolve um cookie opaco `nxtag_preview` (HttpOnly, SameSite=Strict,
// Path=/preview/) que aponta, só em memória, para o token; cada pedido do proxy confere o
// token de novo (revogar corta o preview no pedido seguinte). O token nunca vai na URL.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Context, Hono, MiddlewareHandler } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { procs } from '@agentic-os/devtools'
import type { RepoKey } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { SERVER_DIR } from '../boot/config.js'
import { need } from '../access/access.js'

/** Previews sobem na primeira porta livre a partir desta (o web principal fica fora da faixa). */
export const PREVIEW_BASE_PORT = 5190
const WEB_DIR = resolve(SERVER_DIR, '../web')
/** O `web/` não tem package.json próprio: o vite é dependência do app (`apps/agentic-nxt-agents`). */
const VITE_BIN = resolve(SERVER_DIR, '../node_modules/.bin/vite')
/** Preview que subiu há menos que isto e morreu: devolve o erro em vez de subir outro em loop. */
const RETRY_MS = 60_000
const ALIVE = new Set(['starting', 'up', 'running'])
const labelOf = (root: string) => `preview-cards ${root}`
const rootOfLabel = (label: string) => (label.startsWith('preview-cards ') ? label.slice('preview-cards '.length) : null)
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** Header do token do app (o mesmo do `@agentic-os/access`, `x-<app>-token`). */
const TOKEN_HEADER = 'x-nxtag-token'
export const PREVIEW_COOKIE = 'nxtag_preview'
const SESSION_TTL_MS = 12 * 60 * 60_000

/** Id do preview de uma raiz: estável (mesma raiz → mesmo `/preview/<id>/`), sem expor o caminho. */
export const previewId = (root: string) => `wt-${createHash('sha1').update(resolve(root)).digest('hex').slice(0, 10)}`
/** `base` do Vite de preview e prefixo do proxy. */
export const previewBase = (id: string) => `/preview/${id}/`
const ID_RE = 'wt-[0-9a-f]{10}'

/**
 * Tira só o `token` da query, sem reserializar o resto: `URLSearchParams` vira
 * `?import&raw` em `?import=&raw=`, e o Vite deixa de reconhecer o `?raw` (devolve o
 * arquivo cru no lugar do módulo e o preview fica em branco).
 */
export const withoutToken = (search: string) => {
  const kept = search.replace(/^\?/, '').split('&').filter((kv) => kv && kv.split('=')[0] !== 'token')
  return kept.length ? `?${kept.join('&')}` : ''
}

type RunLite = { id: string; source?: { kind: 'main' | 'worktree'; workId?: string }; workId?: string }
type WorkLite = { id: string; worktrees?: { repo: RepoKey; path: string }[] }

export type CardsRoot = {
  runId: string
  kind: 'main' | 'worktree'
  root: string
  workId?: string
  /** Base relativa do preview (`/preview/<id>/`, só worktree); `null` = os cards do próprio web. */
  url: string | null
  ready: boolean
  /** O run é de trabalho, mas os cards caíram na main (e por quê). */
  warning?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Proc de preview do formato atual (com `base`); um antigo, sem base, não serve pelo proxy. */
const withBase = (p: Pick<procs.Proc, 'cmd'>) => !!p.cmd?.includes('NXTAG_PREVIEW_BASE=')

/** Cabeçalhos do pedido que seguem para o Vite (nada de token, cookie ou proxy). */
const FORWARD = ['accept', 'accept-language', 'if-none-match', 'if-modified-since', 'cache-control', 'user-agent']
/** Cabeçalhos da resposta do Vite que não voltam (o `fetch` já descomprimiu; hop-by-hop). */
const DROP = ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie']

export interface PreviewOptions {
  /** `fetch` para o Vite de preview (testes). */
  fetch?: typeof fetch
}

export async function register(app: Hono, ctx: AppContext, opts: PreviewOptions = {}) {
  const upstream = opts.fetch ?? fetch
  const headers: Record<string, string> = ctx.cfg?.token ? { [TOKEN_HEADER]: ctx.cfg.token } : {}
  const get = async <T>(path: string): Promise<T | null> => {
    const r = await app.request(path, { headers })
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null
    return (await r.json()) as T
  }
  /** Algo responde na porta (qualquer status). */
  const portBusy = (port: number) =>
    upstream(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) }).then(
      () => true,
      () => false,
    )
  /** O Vite de preview já serve a base dele. */
  const baseUp = (port: number, base: string) =>
    upstream(`http://127.0.0.1:${port}${base}`, { signal: AbortSignal.timeout(800) }).then(
      (r) => r.ok,
      () => false,
    )

  // --- sessões do iframe (cookie opaco → token, só em memória) ---
  const sessions = new Map<string, { token: string; exp: number }>()
  const sidOfToken = new Map<string, string>()
  function sessionFor(token: string): string {
    const now = Date.now()
    for (const [sid, s] of sessions)
      if (s.exp <= now) {
        sessions.delete(sid)
        sidOfToken.delete(s.token)
      }
    const known = sidOfToken.get(token)
    if (known && sessions.has(known)) {
      sessions.get(known)!.exp = now + SESSION_TTL_MS
      return known
    }
    const sid = randomBytes(24).toString('base64url')
    sessions.set(sid, { token, exp: now + SESSION_TTL_MS })
    sidOfToken.set(token, sid)
    return sid
  }
  const isHttps = (c: Context) => new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https'
  /** Pedido com token (header/`?token=`): o iframe ganha o cookie que o representa. */
  function grantIframe(c: Context) {
    const token = c.req.header(TOKEN_HEADER) || c.req.query('token')
    if (!token) return
    setCookie(c, PREVIEW_COOKIE, sessionFor(token), { path: '/preview/', httpOnly: true, sameSite: 'Strict', secure: isHttps(c), maxAge: SESSION_TTL_MS / 1000 })
  }

  /** Últimas linhas do log de um preview que morreu, como erro legível. */
  async function deadError(id: string, root: string) {
    const p = await ctx.procs.get(id, 12)
    const log = (p?.log ?? []).filter((l) => l.trim()).slice(-6).join('\n')
    return new Error(`o Vite de preview dos cards de ${root} encerrou (proc ${id})${log ? `:\n${log}` : ''}`)
  }

  /** Vite de preview da raiz: reaproveita o vivo ou sobe um novo. */
  async function ensurePreview(root: string): Promise<{ url: string; ready: boolean }> {
    const base = previewBase(previewId(root))
    const all = await ctx.procs.list()
    const mine = all.filter((p) => p.label === labelOf(root)).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
    const live = mine.find((p) => ALIVE.has(String(p.status)) && p.port && withBase(p))
    if (live?.port) return { url: base, ready: await baseUp(live.port, base) }
    // preview vivo do formato antigo (URL absoluta, sem base): encerra e sobe o novo
    for (const old of mine.filter((p) => ALIVE.has(String(p.status)) && !withBase(p))) await ctx.procs.stopView(old.id).catch(() => undefined)
    if (mine[0]?.startedAt && withBase(mine[0]) && Date.now() - mine[0].startedAt < RETRY_MS) throw await deadError(mine[0].id, root)

    const taken = new Set((await ctx.procs.list()).filter((p) => ALIVE.has(String(p.status))).map((p) => p.port))
    let port = PREVIEW_BASE_PORT
    while (taken.has(port) || (await portBusy(port))) port++
    const proc = await ctx.procs.start({
      project: 'agentic-os',
      cwd: WEB_DIR,
      cmd: `NXT_APP_ROOT=${shq(root)} NXTAG_PREVIEW_BASE=${shq(base)} NXTAG_WEB_PORT=${port} NXTAG_API_PORT=${ctx.cfg.port} exec ${shq(VITE_BIN)} --port ${port} --strictPort`,
      mode: 'serve',
      label: labelOf(root),
      port,
    })
    // o Vite responde em ~1–3s; a tela repete a consulta enquanto `ready` for false
    for (let i = 0; i < 10; i++) {
      if (await baseUp(port, base)) return { url: base, ready: true }
      const now = (await ctx.procs.list()).find((p) => p.id === proc.id)
      if (now && !ALIVE.has(String(now.status))) throw await deadError(proc.id, root)
      await sleep(500)
    }
    return { url: base, ready: false }
  }

  /** Porta do Vite vivo de um id de preview. */
  async function portOf(id: string): Promise<number | null> {
    const all = await ctx.procs.list()
    const p = all.find((x) => {
      const root = rootOfLabel(x.label)
      return root !== null && ALIVE.has(String(x.status)) && x.port && withBase(x) && previewId(root) === id
    })
    return p?.port ?? null
  }

  const fail = (c: Context, e: unknown) => c.json({ error: e instanceof Error ? e.message : String(e) }, 422)

  app.get('/api/preview/cards', need('ver'), async (c) => {
    const runId = c.req.query('runId')
    if (!runId) return c.json({ error: 'runId obrigatório' }, 400)
    const run = await get<RunLite>(`/api/runs/${encodeURIComponent(runId)}`)
    if (!run) return c.json({ error: `run ${runId} não encontrado` }, 404)
    const main: CardsRoot = { runId, kind: 'main', root: ctx.roots.app, url: null, ready: true }
    const workId = run.source?.kind === 'worktree' ? (run.source.workId ?? run.workId) : undefined
    if (!workId) return c.json(main)
    try {
      const work = await get<WorkLite>(`/api/works/${encodeURIComponent(workId)}`)
      if (!work) return c.json({ ...main, workId, warning: `trabalho ${workId} não encontrado — cards da main` })
      const wt = work.worktrees?.find((w) => w.repo === 'app')?.path
      if (!wt) return c.json({ ...main, workId })
      if (!existsSync(wt)) return c.json({ ...main, workId, warning: `worktree do app sumiu (${wt}) — cards da main` })
      const root = resolve(wt)
      const { url, ready } = await ensurePreview(root)
      grantIframe(c)
      return c.json({ runId, kind: 'worktree', root, workId, url, ready } satisfies CardsRoot)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/preview/procs', need('ver'), async (c) => {
    const all = await ctx.procs.list()
    return c.json(all.filter((p) => p.label.startsWith('preview-cards ') && ALIVE.has(String(p.status))))
  })

  app.delete('/api/preview/procs/:id', need('lab:script'), async (c) => {
    try {
      const all = await ctx.procs.list()
      const p = all.find((x) => x.id === c.req.param('id') && x.label.startsWith('preview-cards '))
      if (!p) return c.json({ error: 'preview não encontrado' }, 404)
      await ctx.procs.stopView(p.id)
      return c.json({ ok: true })
    } catch (e) {
      return fail(c, e)
    }
  })

  // --- proxy /preview/<id>/* ---

  /** Acesso em `/preview/*`: o cookie do iframe vira o token do pedido; depois, o middleware de sempre. */
  const previewAccess: MiddlewareHandler = async (c, next) => {
    const a = ctx.access
    if (!a) return next()
    ;(c as unknown as { set(k: string, v: unknown): void }).set('access', a)
    const sid = getCookie(c, PREVIEW_COOKIE)
    const s = sid ? sessions.get(sid) : undefined
    if (s && s.exp > Date.now() && !c.req.header(TOKEN_HEADER)) {
      const h = new Headers(c.req.raw.headers)
      h.set(TOKEN_HEADER, s.token)
      c.req.raw = new Request(c.req.raw, { headers: h })
    }
    return (a.mw as unknown as MiddlewareHandler)(c, next)
  }
  app.use('/preview/*', previewAccess)

  app.get(`/preview/:id{${ID_RE}}/*`, need('ver'), async (c) => {
    const id = c.req.param('id')
    const port = await portOf(id)
    if (!port) return c.json({ error: `preview ${id} não está no ar — abra o run de novo` }, 404)
    const u = new URL(c.req.url)
    const fwd = new Headers({ 'accept-encoding': 'identity' })
    for (const k of FORWARD) {
      const v = c.req.header(k)
      if (v) fwd.set(k, v)
    }
    try {
      const res = await upstream(`http://127.0.0.1:${port}${u.pathname}${withoutToken(u.search)}`, { method: c.req.method, headers: fwd, redirect: 'manual', signal: AbortSignal.timeout(30_000) })
      const out = new Headers(res.headers)
      for (const k of DROP) out.delete(k)
      return new Response(c.req.method === 'HEAD' ? null : res.body, { status: res.status, headers: out })
    } catch (e) {
      return c.json({ error: `preview ${id} não respondeu (${e instanceof Error ? e.message : String(e)})` }, 502)
    }
  })
}
