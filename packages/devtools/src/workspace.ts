import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { devtoolsConfig } from './config.js'

/**
 * Subprojetos ao vivo de um repo — do disco, não da foto do registro: `nx graph`, depois
 * `pnpm-workspace.yaml` / `package.json#workspaces`, depois as pastas de workspace.
 * O registro de projetos (o resolver injetado) entra só como comparação (`registered`,
 * `missing`). Nada aqui grava fora do `cacheDir` (o JSON do `nx graph`).
 */

const exec = promisify(execFile)

export type WorkspaceTool = 'nx' | 'pnpm' | 'dirs' | 'none'
export type SubprojectKind = 'app' | 'package' | 'other'

export interface Subproject {
  name: string
  root: string
  path: string
  kind: SubprojectKind
  registered: boolean
  missing: boolean
  port?: number
  scripts: string[]
  targets: string[]
  deps: string[]
}

export interface Workspace {
  tool: WorkspaceTool
  warning?: string
  subprojects: Subproject[]
}

const WORKSPACE_DIRS = ['apps', 'packages', 'services', 'libs', 'modules']
const CACHE_MS = 60_000
const PORT_RE = /--port\s+(\d+)|(?:^|\s)-p\s+(\d+)|PORT=(\d+)/

export function portOf(cmd: string | undefined): number | undefined {
  const m = PORT_RE.exec(cmd ?? '')
  return m ? Number(m[1] ?? m[2] ?? m[3]) : undefined
}

const kindByFolder = (root: string): SubprojectKind => {
  const top = root.split('/')[0]
  if (top === 'apps' || top === 'services') return 'app'
  if (top === 'packages' || top === 'libs' || top === 'modules') return 'package'
  return 'other'
}

const normRoot = (p: string) => p.replace(/^\.\//, '').replace(/\/+$/, '')

async function readJson(file: string): Promise<any> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

/** Um candidato achado no disco antes de cruzar com o registro. */
interface Found {
  name: string
  root: string
  kind: SubprojectKind
  targets: string[]
  deps: string[]
  devCommand?: string
}

// ---------------------------------------------------------------------------
// nx
// ---------------------------------------------------------------------------

async function fromNx(repoPath: string): Promise<Found[]> {
  const bin = join(repoPath, 'node_modules', '.bin', 'nx')
  if (!existsSync(bin)) throw new Error('nx.json sem node_modules/.bin/nx (rode pnpm install)')
  const { cacheDir, nxTimeoutMs } = devtoolsConfig()
  await mkdir(cacheDir, { recursive: true })
  const file = join(cacheDir, `nx-${createHash('sha1').update(repoPath).digest('hex')}.json`)
  await exec(bin, ['graph', `--file=${file}`], { cwd: repoPath, timeout: nxTimeoutMs, maxBuffer: 16 * 1024 * 1024 })
  const raw = await readJson(file)
  const nodes: Record<string, any> = raw?.graph?.nodes
  if (!nodes) throw new Error('nx graph sem graph.nodes')
  const deps: Record<string, Array<{ target: string }>> = raw.graph.dependencies ?? {}
  const out: Found[] = []
  for (const [name, node] of Object.entries(nodes)) {
    const root = normRoot(String(node?.data?.root ?? ''))
    if (!root || root === '.') continue // projeto raiz não é subprojeto
    const type = node.data.projectType
    const targets = node.data.targets ?? {}
    out.push({
      name,
      root,
      kind: type === 'application' ? 'app' : type === 'library' ? 'package' : kindByFolder(root),
      targets: Object.keys(targets),
      deps: [...new Set((deps[name] ?? []).map((d) => d.target))].filter((t) => t !== name && t in nodes),
      devCommand: targets.dev?.options?.command,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// pnpm-workspace / package.json#workspaces / pastas
// ---------------------------------------------------------------------------

/** `packages:` do pnpm-workspace.yaml por regex (sem lib YAML). */
async function pnpmPatterns(repoPath: string): Promise<string[]> {
  let text: string
  try {
    text = await readFile(join(repoPath, 'pnpm-workspace.yaml'), 'utf8')
  } catch {
    return []
  }
  const out: string[] = []
  let inPackages = false
  for (const line of text.split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true
      continue
    }
    if (!inPackages) continue
    const item = /^\s+-\s+["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line)
    if (item) out.push(item[1].trim())
    else if (/^\S/.test(line)) inPackages = false
  }
  return out
}

async function packageJsonPatterns(repoPath: string): Promise<string[]> {
  const pkg = await readJson(join(repoPath, 'package.json'))
  const ws = pkg?.workspaces
  const list = Array.isArray(ws) ? ws : Array.isArray(ws?.packages) ? ws.packages : []
  return list.filter((x: unknown): x is string => typeof x === 'string')
}

const subdirs = async (dir: string) =>
  (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules').map((d) => d.name)

/** Expande `dir/*`, `dir/**` e `dir` literal em roots relativos; `!` exclui. */
async function expand(repoPath: string, patterns: string[], needPackageJson: boolean): Promise<string[]> {
  const roots = new Set<string>()
  const excluded = new Set<string>()
  for (const raw of patterns) {
    const neg = raw.startsWith('!')
    const pat = normRoot(neg ? raw.slice(1) : raw)
    const glob = /^(.*?)\/\*\*?$/.exec(pat)
    const found = glob ? (await subdirs(join(repoPath, glob[1]))).map((d) => `${glob[1]}/${d}`) : pat.includes('*') ? [] : [pat]
    for (const r of found) {
      if (neg) excluded.add(r)
      // `project.json` também conta: projeto nx sem package.json (ex.: workflows n8n).
      else if (!needPackageJson || existsSync(join(repoPath, r, 'package.json')) || existsSync(join(repoPath, r, 'project.json'))) roots.add(r)
    }
  }
  return [...roots].filter((r) => !excluded.has(r) && r !== '.')
}

async function fromPatterns(repoPath: string): Promise<{ tool: 'pnpm' | 'dirs'; roots: string[] } | null> {
  const patterns = [...(await pnpmPatterns(repoPath)), ...(await packageJsonPatterns(repoPath))]
  if (patterns.length) {
    const roots = await expand(repoPath, patterns, true)
    if (roots.length) return { tool: 'pnpm', roots }
  }
  const present = WORKSPACE_DIRS.filter((d) => existsSync(join(repoPath, d)))
  if (present.length) {
    const roots = await expand(repoPath, present.map((d) => `${d}/*`), false)
    if (roots.length) return { tool: 'dirs', roots }
  }
  return null
}

// ---------------------------------------------------------------------------
// Descoberta
// ---------------------------------------------------------------------------

const cache = new Map<string, { at: number; value: Promise<Workspace> }>()

export function discover(repoPath: string, opts: { refresh?: boolean } = {}): Promise<Workspace> {
  const hit = cache.get(repoPath)
  if (!opts.refresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value
  const value = compute(repoPath)
  cache.set(repoPath, { at: Date.now(), value })
  value.catch(() => cache.delete(repoPath))
  return value
}

async function compute(repoPath: string): Promise<Workspace> {
  if (!existsSync(repoPath)) return { tool: 'none', warning: `repo não existe: ${repoPath}`, subprojects: [] }
  let tool: WorkspaceTool = 'none'
  let warning: string | undefined
  let found: Found[] = []

  if (existsSync(join(repoPath, 'nx.json'))) {
    try {
      found = await fromNx(repoPath)
      tool = 'nx'
    } catch (e) {
      const err = e as NodeJS.ErrnoException & { killed?: boolean; stderr?: string }
      const why = err.killed ? `timeout de ${devtoolsConfig().nxTimeoutMs} ms` : (err.stderr?.trim().split('\n').at(-1) || err.message)
      warning = `nx graph falhou: ${why}`
    }
  }
  if (tool === 'none') {
    try {
      const r = await fromPatterns(repoPath)
      if (r) {
        tool = r.tool
        found = r.roots.map((root) => ({ name: '', root, kind: kindByFolder(root), targets: [], deps: [] }))
      }
    } catch (e) {
      warning = [warning, `descoberta por arquivos falhou: ${e instanceof Error ? e.message : e}`].filter(Boolean).join(' · ')
    }
  }

  // Cruza com o registro de projetos (por path do repo).
  let registered: Array<{ name: string; subpath: string }> = []
  let projectName = ''
  try {
    const proj = (await devtoolsConfig().resolver.list()).find((p) => p.path === repoPath || p.path.replace(/\/+$/, '') === repoPath)
    registered = proj?.subprojects ?? []
    projectName = proj?.name ?? ''
  } catch {
    /* sem registro: ninguém registrado */
  }
  const regRoots = new Set(registered.map((s) => normRoot(s.subpath)))

  const subprojects: Subproject[] = await Promise.all(
    found.map(async (f) => {
      const pkg = await readJson(join(repoPath, f.root, 'package.json'))
      const scripts: Record<string, string> = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
      const port = portOf(scripts.dev) ?? portOf(f.devCommand)
      return {
        name: f.name || (typeof pkg?.name === 'string' && pkg.name) || f.root.split('/').at(-1)!,
        root: f.root,
        path: join(repoPath, f.root),
        kind: f.kind,
        registered: regRoots.has(f.root),
        missing: false,
        ...(port ? { port } : {}),
        scripts: Object.keys(scripts),
        targets: f.targets,
        deps: f.deps,
      }
    }),
  )
  subprojects.sort((a, b) => a.root.localeCompare(b.root))

  const foundRoots = new Set(subprojects.map((s) => s.root))
  for (const s of registered) {
    const root = normRoot(s.subpath)
    // Pasta existente que a descoberta não vê não é "ausente" — só a que sumiu do disco.
    if (foundRoots.has(root) || existsSync(join(repoPath, root))) continue
    subprojects.push({
      name: projectName && s.name.startsWith(`${projectName}-`) ? s.name.slice(projectName.length + 1) : s.name,
      root,
      path: join(repoPath, root),
      kind: kindByFolder(root),
      registered: true,
      missing: true,
      scripts: [],
      targets: [],
      deps: [],
    })
  }

  return { tool, ...(warning ? { warning } : {}), subprojects }
}

/** Contagem rápida para a lista de projetos: só pnpm/pastas, nunca `nx graph`. */
export async function quickCount(repoPath: string): Promise<number> {
  try {
    if (!existsSync(repoPath)) return 0
    return (await fromPatterns(repoPath))?.roots.length ?? 0
  } catch {
    return 0
  }
}
