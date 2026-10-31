// Feature Sync: checagens técnicas de drift entre os 3 repos NXT (+ matriz do catálogo),
// "abrir trabalho de sync" a partir de uma checagem vermelha e o pareamento das
// perguntas da anamnese por produto e versão. Só lê os repos.
import type { Hono } from 'hono'
import { catalog, defaultVaultNxt, PRODUCT_IDS, runDriftChecks, type DriftCheck, type DriftCheckId, type MatrixRow, type ProductId, type Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { ttlCache } from './cache.js'
import { linkStore, openWorkFor, syncWorkDraft } from './drift-work.js'
import { questionsReport } from './questions.js'
import { worksClient, type WorksClient } from './works.js'
import { need } from '../access/access.js'

/** Checagem como o front recebe: com o trabalho de sync já aberto para ela, se houver. */
export type SyncCheck = DriftCheck & { openWorkId?: string }

export interface SyncReport {
  /** `main` ou o id do trabalho cujos worktrees foram checados. */
  root: string
  generatedAt: string
  checks: SyncCheck[]
  matrix: MatrixRow[]
}

const CACHE_MS = 30_000

export function register(app: Hono, ctx: AppContext) {
  const cache = ttlCache(CACHE_MS)
  const works = worksClient(app, ctx, cache)
  const links = linkStore(ctx.dataDir)
  // validador do rules-parity: o vault-nxt ao lado das mains (não muda por trabalho)
  const vaultNxt = defaultVaultNxt(ctx.roots)

  /** Raízes de `?root=`: main ou os worktrees de um trabalho (null = trabalho não existe). */
  const rootsOf = async (root: string, client: WorksClient): Promise<Roots | null> => {
    if (root === 'main') return ctx.roots
    const w = await client.get(root)
    return w ? client.roots(w) : null
  }

  const scan = (root: string, roots: Roots) =>
    cache.get(`sync:${root}`, async () => {
      const [checks, cat] = await Promise.all([runDriftChecks(roots, { vaultNxt }), catalog(roots)])
      return { root, generatedAt: new Date().toISOString(), checks, matrix: cat.matrix }
    })

  const report = async (root: string): Promise<SyncReport | null> => {
    const roots = await rootsOf(root, works)
    if (!roots) return null
    const [base, saved, list] = await Promise.all([scan(root, roots), links.load(), works.list()])
    return { ...base, checks: base.checks.map((c) => withWork(c, openWorkFor(c.id, saved, list))) }
  }

  app.get('/api/sync', need('ver'), async (c) => {
    const root = c.req.query('root') || 'main'
    const r = await report(root)
    return r ? c.json(r) : c.json({ error: `trabalho ${root} não encontrado` }, 404)
  })

  app.post('/api/sync/refresh', need('ver'), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { root?: string }
    cache.clear()
    const root = body.root || c.req.query('root') || 'main'
    const r = await report(root)
    return r ? c.json(r) : c.json({ error: `trabalho ${root} não encontrado` }, 404)
  })

  app.post('/api/sync/works', need('trabalhos:criar'), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { check?: DriftCheckId; root?: string }
    const r = body.check ? await report(body.root || 'main') : null
    const check = r?.checks.find((x) => x.id === body.check)
    if (!check) return c.json({ error: `checagem desconhecida: ${body.check ?? '(vazia)'}` }, 400)
    if (check.openWorkId) return c.json({ workId: check.openWorkId, existing: true })
    if (check.ok) return c.json({ error: `${check.id} está ok — nada para sincronizar` }, 409)
    try {
      const workId = await works.create(syncWorkDraft(check))
      await links.set(check.id, workId)
      return c.json({ workId, existing: false }, 201)
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  })

  app.get('/api/sync/questions/:product', need('ver'), async (c) => {
    const product = c.req.param('product') as ProductId
    if (!PRODUCT_IDS.includes(product)) return c.json({ error: `produto desconhecido: ${product}` }, 404)
    const version = c.req.query('version') || 'main'
    const r = await questionsReport(product, version, { roots: ctx.roots, works, cache })
    return r ? c.json(r) : c.json({ error: `trabalho ${version} não encontrado` }, 404)
  })
}

const withWork = (c: DriftCheck, openWorkId: string | undefined): SyncCheck => (openWorkId ? { ...c, openWorkId } : c)
