// Kit dos testes de sync e produtos: as fixtures do nxt-domain como "main", cópias
// descartáveis para simular o worktree de um trabalho e uma feature Trabalhos falsa
// que responde o contrato HTTP (`GET/POST /api/works`).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import type { Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import type { CreateWork, WorkRef } from './works.js'

const FIX = fileURLToPath(new URL('../../../../packages/nxt-domain/src/__fixtures__/', import.meta.url))
export const fixtureRoots: Roots = { app: join(FIX, 'app'), mastra: join(FIX, 'mastra'), agents: join(FIX, 'agents') }

export const tempDir = (prefix: string) => mkdtemp(join(tmpdir(), `nxtag-${prefix}-`))

/**
 * Cópia da fixture `repo` como worktree de um trabalho: repo git com a main original
 * e um branch com `edits` ([arquivo, de, para]) ainda não commitados.
 */
export async function workTree(repo: keyof Roots, edits: [string, string, string][]) {
  const dir = await tempDir(repo)
  await cp(fixtureRoots[repo], dir, { recursive: true })
  const g = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'pipe' })
  g('init', '-q', '-b', 'main')
  g('add', '-A')
  g('commit', '-q', '-m', 'main')
  g('switch', '-q', '-c', 'w')
  for (const [rel, from, to] of edits) {
    const p = join(dir, rel)
    const src = await readFile(p, 'utf8')
    if (!src.includes(from)) throw new Error(`workTree: "${from}" não está em ${rel}`)
    await writeFile(p, src.replace(from, to))
  }
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) }
}

/** Feature Trabalhos falsa: lista, detalhe e criação (guarda os corpos recebidos). */
export function fakeWorks(app: Hono, works: WorkRef[]) {
  const posted: CreateWork[] = []
  app.get('/api/works', (c) => c.json(works))
  app.get('/api/works/:id', (c) => {
    const w = works.find((x) => x.id === c.req.param('id'))
    return w ? c.json(w) : c.json({ error: 'não encontrado' }, 404)
  })
  app.post('/api/works', async (c) => {
    const body = (await c.req.json()) as CreateWork
    posted.push(body)
    const w: WorkRef = { id: `w-${100 + posted.length}`, title: body.title, product: body.product, step: 1, status: 'working', kind: body.kind, about: body.about, repos: body.repos }
    works.push(w)
    return c.json(w, 201)
  })
  return posted
}

export async function testApp(register: (app: Hono, ctx: AppContext) => void | Promise<void>, works: WorkRef[] = [], roots: Roots = fixtureRoots) {
  const dataDir = await tempDir('data')
  const app = new Hono()
  const posted = fakeWorks(app, works)
  const ctx = { roots, dataDir, cfg: { worktreesDir: join(dataDir, 'worktrees') } } as unknown as AppContext
  await register(app, ctx)
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await app.request(path, init)
    return { status: res.status, body: (await res.json()) as T }
  }
  const post = <T>(path: string, body: unknown) => json<T>(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  return { app, ctx, dataDir, posted, json, post, cleanup: () => rm(dataDir, { recursive: true, force: true }) }
}

/** Impressão digital de uma árvore (caminho + sha do conteúdo) — prova de que nada foi escrito. */
export async function treeHash(root: string): Promise<string> {
  const h = createHash('sha256')
  const walk = async (dir: string): Promise<void> => {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p)
      else h.update(p).update(await readFile(p))
    }
  }
  await walk(root)
  return h.digest('hex')
}
