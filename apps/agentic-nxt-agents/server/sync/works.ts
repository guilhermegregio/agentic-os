// Trabalhos vistos daqui: a feature Trabalhos (`server/works/`) é dona da entidade e da
// criação; sync e produtos só falam com ela pela API HTTP (`GET/POST /api/works`),
// chamada em processo com `app.request` — sem importar a feature nem ler o
// `works.json` dela. Sem a feature (ou com ela fora do ar), não há trabalhos.
import { existsSync } from 'node:fs'
import type { Hono } from 'hono'
import { REPO_KEYS, resolveRoots, worktreeRoot, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import type { TtlCache } from './cache.js'
import { changedFiles } from './git.js'

/** O que sync e produtos leem de um trabalho (subconjunto de `Work`/`WorkDetail` da feature Trabalhos). */
export interface WorkRef {
  id: string
  title: string
  product?: string
  step: number
  status?: string
  kind?: string
  repos?: RepoKey[]
  branch?: string
  /** Assunto livre do pedido; o sync grava `sync:<check>` para achar o trabalho de volta. */
  about?: string
  worktrees?: { repo: RepoKey; path: string }[]
}

/** Corpo do `POST /api/works` que o sync manda (superset do pedido do "pedir ajuste"). */
export interface CreateWork {
  title: string
  kind: 'sync'
  repos: RepoKey[]
  context: string
  product?: string
  about: string
  text: string
}

/** Trabalho ainda não está no ar (passo 7 = "No ar"). */
export const isOpen = (w: WorkRef) => (w.step ?? 0) < 7

export type WorkChanges = Record<RepoKey, string[]>

export function worksClient(app: Hono, ctx: AppContext, cache: TtlCache) {
  const token = ctx.cfg?.token
  const call = async (path: string, init: RequestInit = {}) =>
    app.request(path,{ ...init, headers: { 'content-type': 'application/json', ...(token ? { 'x-nxtag-token': token } : {}), ...init.headers } })
  const json = async <T>(path: string): Promise<T | null> => {
    const res = await call(path).catch(() => null)
    if (!res?.ok || !res.headers.get('content-type')?.includes('application/json')) return null
    return (await res.json()) as T
  }

  const client = {
    async list(): Promise<WorkRef[]> {
      const out = await json<WorkRef[] | { works?: WorkRef[] }>('/api/works')
      return Array.isArray(out) ? out : (out?.works ?? [])
    },

    get: (id: string) => json<WorkRef>(`/api/works/${encodeURIComponent(id)}`),

    /** Cria pela feature Trabalhos; devolve o id (aceita `{ id }`, `{ workId }` ou `{ work: { id } }`). */
    async create(body: CreateWork): Promise<string> {
      const res = await call('/api/works', { method: 'POST', body: JSON.stringify(body) })
      const out = (await res.json().catch(() => null)) as { id?: string; workId?: string; work?: { id?: string }; error?: string } | null
      const id = out?.id ?? out?.workId ?? out?.work?.id
      if (!res.ok || !id) throw new Error(`POST /api/works → ${res.status}${out?.error ? `: ${out.error}` : ''}`)
      return id
    },

    /** Raízes do trabalho: os worktrees dele (do detalhe ou do layout do `wtree`) sobre a main. */
    async roots(w: WorkRef): Promise<Roots> {
      const detail = w.worktrees ? w : ((await client.get(w.id)) ?? w)
      const overrides: Partial<Roots> = {}
      for (const t of detail.worktrees ?? []) if (REPO_KEYS.includes(t.repo)) overrides[t.repo] = t.path
      if (detail.branch && ctx.cfg?.worktreesDir)
        for (const repo of detail.repos ?? []) {
          const p = worktreeRoot(ctx.cfg.worktreesDir, repo, detail.branch)
          if (!overrides[repo] && existsSync(p)) overrides[repo] = p
        }
      return resolveRoots(overrides, ctx.roots)
    },

    /** Arquivos que o trabalho mudou em cada repo (vazio onde ele não tem worktree). */
    changes(w: WorkRef): Promise<WorkChanges> {
      return cache.get(`changes:${w.id}`, async () => {
        const roots = await client.roots(w)
        const entries = await Promise.all(REPO_KEYS.map(async (k) => [k, roots[k] === ctx.roots[k] ? [] : await changedFiles(roots[k])] as const))
        return Object.fromEntries(entries) as WorkChanges
      })
    },

    /** Trabalhos em aberto com o que cada um muda. */
    async openWithChanges(): Promise<{ work: WorkRef; changes: WorkChanges }[]> {
      const open = (await client.list()).filter(isOpen)
      return Promise.all(open.map(async (work) => ({ work, changes: await client.changes(work) })))
    },
  }
  return client
}

export type WorksClient = ReturnType<typeof worksClient>

/** O trabalho mexe em algum arquivo do repo que comece com um dos prefixos? */
export const touches = (changes: WorkChanges, repo: RepoKey, prefixes: string[]) => changes[repo].some((f) => prefixes.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`)))
