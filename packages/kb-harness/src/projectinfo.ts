import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { herdr } from '@agentic-os/devtools'
import { kbHarnessConfig } from './config.js'
import * as activity from './activity.js'
import {
  expandHome,
  frozenContracts,
  homeOf,
  invalidateConfig,
  kbConfig,
  parseFrontmatter,
  plans,
  projects,
  type FmValue,
  type KbConfig,
  type PlanRow,
  type ProjectHome,
  type ProjectRow,
} from './harness.js'

/**
 * Detalhe do projeto: sobre, relacionados, docs da casa no vault e contratos. Só
 * leitura — o único efeito é o `kb project scan`, que é o `kb` escrevendo a pedido
 * da pessoa. Cada fonte (vault, planos, herdr, sessões) falha sozinha: lista vazia.
 */

const MAX_DOC_BYTES = 512 * 1024
const MAX_DOCS = 200
const MAX_DEPTH = 4
const REPO_DOCS = ['README.md', 'CLAUDE.md'] as const

const under = (cwd: string, p: string) => cwd === p || cwd.startsWith(p + sep)
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function projectRow(name: string): Promise<{ cfg: KbConfig; row: ProjectRow } | null> {
  const cfg = await kbConfig()
  if (!cfg.projects.some((p) => p.name === name)) return null
  const row = (await projects(true)).find((p) => p.name === name)
  return row ? { cfg, row } : null
}

/** Corpo até o primeiro `## `, sem o `# título` de abertura. */
const intro = (body: string) => {
  const cut = /^## /m.exec(body)
  return (cut ? body.slice(0, cut.index) : body).replace(/^\s*# .*\r?\n+/, '').trim()
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Detalhe
// ---------------------------------------------------------------------------

export interface Related {
  groups: Array<{ name: string; title: string | null; members: Array<{ project: string; sub?: string }> }>
  projects: string[]
  plans: Array<{ vault: string; slug: string; title: string; status: string; archived: boolean; activity: activity.ActivitySummary | null }>
  sessions: Array<{ id: string; title: string; state: string; cwd: string; live: boolean; pendingPermissions: number }>
  agents: Array<{ paneId: string; status: string; title: string; cwd: string }>
}

export async function detail(name: string, sessions: () => activity.SessionLike[]) {
  const found = await projectRow(name)
  if (!found) return null
  const { cfg, row } = found
  const home = row.home

  let projectDoc: { fm: Record<string, FmValue>; body: string } | null = null
  if (home) {
    const text = await readText(join(home.path, '_project.md'))
    if (text) projectDoc = parseFrontmatter(text)
  }
  let about: { source: 'vault' | 'readme'; title: string; md: string } | null = null
  if (projectDoc) {
    const title = typeof projectDoc.fm.title === 'string' ? projectDoc.fm.title : name
    about = { source: 'vault', title, md: intro(projectDoc.body) }
  } else if (row.exists) {
    const readme = await readText(join(row.path, 'README.md'))
    if (readme !== null) about = { source: 'readme', title: name, md: intro(parseFrontmatter(readme).body) }
  }

  // Sessões e agentes: cwd igual/abaixo do repo ou num worktree `<repo>-*` do wtree.
  const wtPrefixes = [...new Set([name, basename(row.path)])].map((n) => join(kbHarnessConfig().worktreesDir, `${n}-`))
  const inRepo = (cwd?: string) => Boolean(cwd && (under(cwd, row.path) || wtPrefixes.some((p) => cwd.startsWith(p))))

  const related: Related = {
    groups: row.groups.map((g) => {
      const group = cfg.groups.find((x) => x.name === g)
      const members = (group?.members ?? [])
        .map((m) => {
          const [project, sub] = m.split('#')
          return sub ? { project, sub } : { project }
        })
        .filter((m) => m.project !== name || m.sub)
      return { name: g, title: group?.title ?? null, members }
    }),
    projects: Array.isArray(projectDoc?.fm.projects) ? (projectDoc.fm.projects as string[]).filter((p) => p !== name) : [],
    plans: [],
    sessions: [],
    agents: [],
  }

  try {
    const mine = (await plans(true)).filter((p) => p.projects.includes(name))
    const acts = await activity.activities(mine).catch(() => new Map<string, activity.Activity>())
    related.plans = mine.map((p) => {
      const a = acts.get(`${p.vault}/${p.slug}`)
      return { vault: p.vault, slug: p.slug, title: p.title, status: p.status, archived: p.archived, activity: a ? activity.summary(a) : null }
    })
  } catch {
    /* vault ilegível: sem planos */
  }
  try {
    related.sessions = sessions()
      .filter((s) => s.live && inRepo(s.cwd))
      .map((s) => ({ id: s.id, title: s.title, state: s.state, cwd: s.cwd, live: s.live, pendingPermissions: s.pendingPermissions }))
  } catch {
    /* sem sessões */
  }
  try {
    related.agents = (await herdr.agents())
      .filter((a) => a.agent && a.paneId !== process.env.HERDR_PANE_ID && inRepo(a.cwd))
      .map((a) => ({ paneId: a.paneId, status: a.status, title: a.title, cwd: a.cwd }))
  } catch {
    /* sem herdr */
  }

  return { ...row, home, about, related }
}

// ---------------------------------------------------------------------------
// Docs
// ---------------------------------------------------------------------------

export interface DocEntry {
  rel: string
  title: string
  type: string | null
  folder: string
  size: number
}

async function walk(home: string): Promise<DocEntry[]> {
  const out: DocEntry[] = []
  const visit = async (dir: string, depth: number) => {
    if (out.length >= MAX_DOCS) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      if (out.length >= MAX_DOCS) return
      if (e.name.startsWith('.')) continue
      const abs = join(dir, e.name)
      const rel = relative(home, abs).split(sep).join('/')
      if (e.isDirectory()) {
        if (rel === 'behaviors' || e.name === 'node_modules' || e.name === 'graphify-out') continue
        if (depth < MAX_DEPTH) await visit(abs, depth + 1)
        continue
      }
      if (!e.isFile() || !e.name.endsWith('.md')) continue
      let size = 0
      let fm: Record<string, FmValue> = {}
      try {
        size = (await stat(abs)).size
        if (size <= MAX_DOC_BYTES) fm = parseFrontmatter(await readFile(abs, 'utf8')).fm
      } catch {
        /* entra sem frontmatter */
      }
      out.push({
        rel,
        title: typeof fm.title === 'string' && fm.title ? fm.title : e.name.replace(/\.md$/, ''),
        type: typeof fm.type === 'string' && fm.type ? fm.type : null,
        folder: rel.includes('/') ? rel.split('/').slice(0, -1).join('/') : '',
        size,
      })
    }
  }
  await visit(home, 1)
  const rank = (d: DocEntry) => (d.rel === '_project.md' ? 0 : d.folder ? 2 : 1)
  return out.sort((a, b) => rank(a) - rank(b) || a.folder.localeCompare(b.folder) || a.rel.localeCompare(b.rel))
}

export async function docs(name: string): Promise<{ home: ProjectHome | null; tree: DocEntry[]; repo: Array<{ rel: string; exists: boolean }> } | null> {
  const cfg = await kbConfig()
  const proj = cfg.projects.find((p) => p.name === name)
  if (!proj) return null
  const home = homeOf(cfg, name)
  let tree: DocEntry[] = []
  if (home) {
    try {
      tree = await walk(home.path)
    } catch {
      tree = []
    }
  }
  const repo = REPO_DOCS.map((rel) => ({ rel, exists: existsSync(join(proj.path, rel)) }))
  return { home, tree, repo }
}

export class TooLargeError extends Error {
  constructor(readonly size: number) {
    super(`arquivo grande demais (${Math.round(size / 1024)} KB > ${MAX_DOC_BYTES / 1024} KB)`)
  }
}

/**
 * Um doc: `README.md`/`CLAUDE.md` do repo, ou um `.md` cujo path real (symlinks
 * resolvidos) fica dentro da casa. Qualquer outra coisa é `null` → 404, sem ler nada.
 */
export async function doc(name: string, rel: string): Promise<{ rel: string; fm: Record<string, FmValue>; body: string } | null> {
  const cfg = await kbConfig()
  const proj = cfg.projects.find((p) => p.name === name)
  if (!proj || !rel || rel.includes('\0')) return null

  let file: string | null = null
  if ((REPO_DOCS as readonly string[]).includes(rel)) {
    file = join(proj.path, rel)
  } else {
    const home = homeOf(cfg, name)
    if (!home || !rel.endsWith('.md')) return null
    const abs = resolve(home.path, rel)
    if (!under(abs, home.path) || abs === home.path) return null
    try {
      const [realHome, realFile] = await Promise.all([realpath(home.path), realpath(abs)])
      if (!under(realFile, realHome)) return null
      file = realFile
    } catch {
      return null
    }
  }

  let size: number
  try {
    const st = await stat(file)
    if (!st.isFile()) return null
    size = st.size
  } catch {
    return null
  }
  if (size > MAX_DOC_BYTES) throw new TooLargeError(size)
  const text = await readText(file)
  if (text === null) return null
  const { fm, body } = parseFrontmatter(text)
  return { rel, fm, body }
}

// ---------------------------------------------------------------------------
// Contratos
// ---------------------------------------------------------------------------

export interface ProjectContract {
  file: string
  path: string
  body: string
  frozen: { plan: string; frozenAt: string | null } | null
  plans: Array<{ vault: string; slug: string; archived: boolean }>
}

export async function contracts(name: string): Promise<ProjectContract[] | null> {
  const cfg = await kbConfig()
  if (!cfg.projects.some((p) => p.name === name)) return null
  const home = homeOf(cfg, name)
  if (!home) return []
  const dir = join(home.path, 'behaviors')
  // `behaviors/*.feature.md` e um nível de subpasta (`behaviors/app/*.feature.md`).
  const files: string[] = []
  try {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.feature.md')) files.push(e.name)
      else if (e.isDirectory() && !e.name.startsWith('.'))
        for (const f of await readdir(join(dir, e.name)).catch(() => [] as string[])) if (f.endsWith('.feature.md')) files.push(`${e.name}/${f}`)
    }
  } catch {
    return []
  }
  files.sort((a, b) => Number(a.includes('/')) - Number(b.includes('/')) || a.localeCompare(b))
  const [index, allPlans] = await Promise.all([
    frozenContracts().catch(() => []),
    plans(true).catch(() => [] as PlanRow[]),
  ])

  return Promise.all(
    files.map(async (file): Promise<ProjectContract> => {
      const path = join(dir, file)
      // Plano cita pelo path resolvido; entrada que não resolve (ex.: prefixada com o
      // nome da pasta do vault) ainda conta se termina em `10-projects/<nome>/behaviors/<file>`.
      const tail = `10-projects/${name}/behaviors/${file}`
      const citing = allPlans.filter((p) => p.contractFiles.some((c) => c.path === path || (!c.exists && c.file.endsWith(tail))))
      // Freeze: índice do kb pelo path resolvido; sem entrada, o `contracts_frozen_at`
      // de um plano que cita o contrato (o índice perde a entrada quando o plano arquiva).
      const entry = index.find((f) => resolve(expandHome(f.file)) === path)
      const byPlan = citing.filter((p) => p.contractsFrozenAt).sort((a, b) => Number(a.archived) - Number(b.archived))[0]
      const frozen = entry
        ? { plan: entry.plan, frozenAt: entry.frozen_at ?? null }
        : byPlan
          ? { plan: byPlan.slug, frozenAt: byPlan.contractsFrozenAt ?? null }
          : null
      return {
        file,
        path,
        body: (await readText(path)) ?? '',
        frozen,
        plans: citing.map((p) => ({ vault: p.vault, slug: p.slug, archived: p.archived })),
      }
    }),
  )
}

// ---------------------------------------------------------------------------
// kb project scan
// ---------------------------------------------------------------------------

/** `kb project scan <nome>`: quem grava é o `kb`, disparado pela pessoa na web. */
export async function kbScan(name: string): Promise<{ ok: boolean; log: string } | null> {
  const cfg = await kbConfig()
  if (!cfg.projects.some((p) => p.name === name)) return null
  const result = await new Promise<{ ok: boolean; log: string }>((done) => {
    execFile('kb', ['project', 'scan', name], { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const log = [`$ kb project scan ${name}`, stdout.trim(), stderr.trim(), err ? `✗ ${errMsg(err)}` : '']
        .filter(Boolean)
        .join('\n')
      done({ ok: !err, log })
    })
  })
  invalidateConfig()
  return result
}
