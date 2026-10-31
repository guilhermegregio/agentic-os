// Feature preview: os cards do run com os componentes da raiz certa do nxt-app-workout.
// Run de um trabalho com worktree do app → um Vite de preview do próprio web com
// `NXT_APP_ROOT=<worktree>`, como proc gerenciado (um por raiz, reaproveitado); a tela
// Run embute esse Vite num iframe. Sem worktree do app, os cards vêm do web principal
// (main) e nenhum proc sobe.
//
//   GET    /api/preview/cards?runId=   raiz dos cards do run (+ url do preview, subindo se preciso)
//   GET    /api/preview/procs          previews vivos
//   DELETE /api/preview/procs/:id      encerra um preview
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Context, Hono } from 'hono'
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
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

type RunLite = { id: string; source?: { kind: 'main' | 'worktree'; workId?: string }; workId?: string }
type WorkLite = { id: string; worktrees?: { repo: RepoKey; path: string }[] }

export type CardsRoot = {
  runId: string
  kind: 'main' | 'worktree'
  root: string
  workId?: string
  /** Base do Vite de preview (só worktree); `null` = os cards do próprio web. */
  url: string | null
  ready: boolean
  /** O run é de trabalho, mas os cards caíram na main (e por quê). */
  warning?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function register(app: Hono, ctx: AppContext) {
  const headers: Record<string, string> = ctx.cfg?.token ? { 'x-nxtag-token': ctx.cfg.token } : {}
  const get = async <T>(path: string): Promise<T | null> => {
    const r = await app.request(path, { headers })
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null
    return (await r.json()) as T
  }
  const portUp = (port: number) =>
    fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) }).then(
      (r) => r.ok,
      () => false,
    )

  /** Últimas linhas do log de um preview que morreu, como erro legível. */
  async function deadError(id: string, root: string) {
    const p = await ctx.procs.get(id, 12)
    const log = (p?.log ?? []).filter((l) => l.trim()).slice(-6).join('\n')
    return new Error(`o Vite de preview dos cards de ${root} encerrou (proc ${id})${log ? `:\n${log}` : ''}`)
  }

  /** Vite de preview da raiz: reaproveita o vivo ou sobe um novo. */
  async function ensurePreview(root: string): Promise<{ url: string; ready: boolean }> {
    const all = await ctx.procs.list()
    const mine = all.filter((p) => p.label === labelOf(root)).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
    const live = mine.find((p) => ALIVE.has(String(p.status)) && p.port)
    if (live?.port) return { url: `http://127.0.0.1:${live.port}`, ready: await portUp(live.port) }
    if (mine[0]?.startedAt && Date.now() - mine[0].startedAt < RETRY_MS) throw await deadError(mine[0].id, root)

    const taken = new Set(all.filter((p) => ALIVE.has(String(p.status))).map((p) => p.port))
    let port = PREVIEW_BASE_PORT
    while (taken.has(port) || (await portUp(port))) port++
    const proc = await ctx.procs.start({
      project: 'agentic-os',
      cwd: WEB_DIR,
      cmd: `NXT_APP_ROOT=${shq(root)} NXTAG_WEB_PORT=${port} NXTAG_API_PORT=${ctx.cfg.port} exec ${shq(VITE_BIN)} --port ${port} --strictPort`,
      mode: 'serve',
      label: labelOf(root),
      port,
    })
    // o Vite responde em ~1–3s; a tela repete a consulta enquanto `ready` for false
    for (let i = 0; i < 10; i++) {
      if (await portUp(port)) return { url: `http://127.0.0.1:${port}`, ready: true }
      const now = (await ctx.procs.list()).find((p) => p.id === proc.id)
      if (now && !ALIVE.has(String(now.status))) throw await deadError(proc.id, root)
      await sleep(500)
    }
    return { url: `http://127.0.0.1:${port}`, ready: false }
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
}
