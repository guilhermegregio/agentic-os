import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { appendFile, open, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import * as commands from './commands.js'
import { devtoolsConfig } from './config.js'
import { portUp } from './net.js'
import { portOf } from './workspace.js'

/**
 * Processos gerenciados: comandos que o Jarvis subiu pela web. Cada um roda
 * `detached` (sessão própria) com stdout/stderr direto num arquivo em `procsDir` —
 * sem pipe para o Jarvis, então processo e log sobrevivem ao restart. O registro vive
 * em `<dataDir>/procs.json`; no boot, pids ainda vivos são adotados.
 */

export type ProcStatus = 'starting' | 'up' | 'running' | 'exited' | 'killed'
export type ExternalStatus = 'up' | 'down' | 'unknown'

interface ProcRecord {
  id: string
  project: string
  subproject: string | null
  cwd: string
  cmd: string
  mode: commands.CommandMode
  label: string
  pid: number | null
  startedAt: number | null
  port: number | null
  /** Gravado: `running` enquanto vivo; `starting`/`up` são calculados na leitura. */
  status: 'running' | 'exited' | 'killed'
  exitCode: number | null
  endedAt: number | null
  /** Início do pid em ticks (`/proc/<pid>/stat`), para não adotar pid reciclado. */
  startTicks?: number | null
}

export interface Proc {
  id: string
  project: string
  subproject: string | null
  cwd: string | null
  cmd: string | null
  mode: commands.CommandMode
  label: string
  pid: number | null
  startedAt: number | null
  port: number | null
  status: ProcStatus | ExternalStatus
  exitCode: number | null
  endedAt: number | null
  exposed: boolean | null
  external?: true
}

export class ProcError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 502,
  ) {
    super(message)
  }
}

const registry = () => join(devtoolsConfig().dataDir, 'procs.json')
const ALIVE = new Set<string>(['starting', 'up', 'running'])
const STOP_GRACE_MS = 5000
const ONE_SHOT_MS = 10 * 60_000
const PORT_WATCH_MS = 60_000
const ADOPT_POLL_MS = 3000
const TAIL_BYTES = 64 * 1024
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)/
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g

const records = new Map<string, ProcRecord>()
/** Pids sem `child` (adotados no boot): o exit é detectado por polling. */
const adopted = new Set<string>()
let booted = false

const logFile = (id: string) => join(devtoolsConfig().procsDir, `${id}.log`)

function save() {
  try {
    const file = registry()
    mkdirSync(devtoolsConfig().dataDir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify([...records.values()], null, 2), 'utf8')
    renameSync(tmp, file)
  } catch (e) {
    console.error('procs: falha ao gravar o registro', e)
  }
}

function pidAlive(pid: number | null): boolean {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Algum processo do grupo (sessão `detached`) ainda vive? */
function groupAlive(pid: number | null): boolean {
  if (!pid) return false
  try {
    process.kill(-pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function startTicks(pid: number): number | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // campos depois do `(comm)`, que pode ter espaços; starttime é o 22º campo
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return Number(rest[19]) || null
  } catch {
    return null
  }
}

const recAlive = (r: ProcRecord) => r.status === 'running'

function markEnded(r: ProcRecord, status: 'exited' | 'killed', exitCode: number | null) {
  if (!recAlive(r)) return
  r.status = status
  r.exitCode = exitCode
  r.endedAt = Date.now()
  adopted.delete(r.id)
  save()
}

function logLine(id: string, line: string) {
  void appendFile(logFile(id), `\n[jarvis] ${line}\n`).catch(() => {})
}

// ---------------------------------------------------------------------------
// cwd e porta
// ---------------------------------------------------------------------------

const inside = (base: string, path: string) => {
  const rel = relative(resolve(base), path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** `cwd` resolvido e dentro de um repo registrado ou de `worktreesDir`; senão lança 400. */
export async function checkCwd(cwd: unknown): Promise<string> {
  if (typeof cwd !== 'string' || !cwd.trim()) throw new ProcError('cwd obrigatório', 400)
  const abs = resolve(cwd.trim())
  const { resolver, worktreesDir } = devtoolsConfig()
  let repos: string[] = []
  try {
    repos = (await resolver.list()).map((p) => p.path)
  } catch {
    /* sem registro: só worktrees */
  }
  if (![...repos, worktreesDir].some((base) => inside(base, abs))) throw new ProcError(`cwd fora dos repos registrados e dos worktrees: ${abs}`, 400)
  try {
    if (!statSync(abs).isDirectory()) throw new Error()
  } catch {
    throw new ProcError(`cwd não é um diretório: ${abs}`, 400)
  }
  return abs
}

/** Porta do catálogo para o mesmo comando (o front nem sempre manda `port`). */
async function catalogPort(project: string, cmd: string): Promise<number | null> {
  try {
    const cat = await commands.catalog(project)
    return cat?.targets.flatMap((t) => t.commands).find((c) => c.cmd === cmd && c.port)?.port ?? null
  } catch {
    return null
  }
}

/** Sem porta conhecida: procura a primeira URL local no log durante os primeiros 60 s. */
function watchPortInLog(r: ProcRecord) {
  if (r.port || !r.startedAt) return
  const timer = setInterval(async () => {
    if (r.port || !recAlive(r) || Date.now() - r.startedAt! > PORT_WATCH_MS) return clearInterval(timer)
    try {
      const fh = await open(logFile(r.id), 'r')
      try {
        const buf = Buffer.alloc(TAIL_BYTES)
        const { bytesRead } = await fh.read(buf, 0, TAIL_BYTES, 0)
        const m = URL_RE.exec(buf.subarray(0, bytesRead).toString('utf8').replace(ANSI_RE, ''))
        if (m) {
          r.port = Number(m[1])
          save()
          clearInterval(timer)
        }
      } finally {
        await fh.close()
      }
    } catch {
      /* log ainda não existe */
    }
  }, 1000)
  timer.unref()
}

function scheduleOneShotTimeout(r: ProcRecord) {
  if (r.mode !== 'run' || !r.startedAt) return
  const left = Math.max(0, r.startedAt + ONE_SHOT_MS - Date.now())
  setTimeout(() => {
    if (!recAlive(r)) return
    logLine(r.id, `one-shot passou de ${ONE_SHOT_MS / 60_000} min: encerrado pelo Jarvis`)
    try {
      stop(r.id)
    } catch {
      /* já encerrou */
    }
  }, left).unref()
}

// ---------------------------------------------------------------------------
// Ciclo de vida
// ---------------------------------------------------------------------------

export interface StartInput {
  project?: string
  subproject?: string | null
  cwd?: string
  cmd?: string
  mode?: string
  label?: string
  port?: number | string | null
}

export async function start(input: StartInput): Promise<Proc & { warning?: string }> {
  const cmd = String(input.cmd ?? '').trim()
  const project = String(input.project ?? '').trim()
  if (!project || !input.cwd || !cmd) throw new ProcError('project, cwd e cmd são obrigatórios', 400)
  const cwd = await checkCwd(input.cwd)
  const { maxProcs, maxProcsEnv } = devtoolsConfig()
  if ([...records.values()].filter(recAlive).length >= maxProcs) throw new ProcError(`limite de ${maxProcs} processos vivos${maxProcsEnv ? ` (${maxProcsEnv})` : ''}`, 409)

  const mode: commands.CommandMode = input.mode === 'serve' ? 'serve' : 'run'
  const given = Number(input.port)
  const port = portOf(cmd) ?? (Number.isInteger(given) && given > 0 ? given : null) ?? (await catalogPort(project, cmd))
  const busy = port ? await portUp(port) : false

  mkdirSync(devtoolsConfig().procsDir, { recursive: true })
  const id = `proc-${randomUUID().slice(0, 8)}`
  const fd = openSync(logFile(id), 'a')
  let child
  try {
    writeSync(fd, `$ ${cmd}\n(cwd: ${cwd})\n\n`)
    child = spawn('bash', ['-lc', cmd], {
      cwd,
      detached: true,
      stdio: ['ignore', fd, fd],
      env: { ...process.env, NO_COLOR: '1' },
    })
  } finally {
    closeSync(fd) // o filho tem a própria cópia do descritor
  }
  const r: ProcRecord = {
    id,
    project,
    subproject: input.subproject || null,
    cwd,
    cmd,
    mode,
    label: String(input.label ?? '').trim() || cmd.split(/\s+/).at(-1)!,
    pid: child.pid ?? null,
    startedAt: Date.now(),
    port,
    status: 'running',
    exitCode: null,
    endedAt: null,
    startTicks: child.pid ? startTicks(child.pid) : null,
  }
  records.set(id, r)
  child.on('exit', (code) => markEnded(r, 'exited', code))
  child.on('error', (err) => {
    logLine(id, `falha ao iniciar: ${err.message}`)
    markEnded(r, 'exited', null)
  })
  child.unref()
  save()
  watchPortInLog(r)
  scheduleOneShotTimeout(r)

  const view = await toView(r)
  return busy ? { ...view, warning: `a porta ${port} já responde — pode ser o mesmo app fora do Jarvis` } : view
}

export function stop(id: string): ProcRecord {
  const r = records.get(id)
  if (!r) throw new ProcError(`processo não encontrado: ${id}`, 404)
  if (!recAlive(r)) throw new ProcError('processo já encerrado', 409)
  const pid = r.pid
  if (pid) {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {
        /* já morreu */
      }
    }
    setTimeout(() => {
      if (!groupAlive(pid) && !pidAlive(pid)) return
      logLine(id, `ainda vivo após ${STOP_GRACE_MS / 1000} s: SIGKILL`)
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* morreu no meio */
        }
      }
    }, STOP_GRACE_MS).unref()
  }
  logLine(id, 'SIGTERM enviado')
  markEnded(r, 'killed', null)
  return r
}

export async function stopView(id: string): Promise<Proc> {
  return toView(stop(id))
}

export async function remove(id: string) {
  const r = records.get(id)
  if (!r) throw new ProcError(`processo não encontrado: ${id}`, 404)
  if (recAlive(r)) throw new ProcError('pare o processo antes de remover', 409)
  records.delete(id)
  lineCache.delete(id)
  save()
  await rm(logFile(id), { force: true }).catch(() => {})
  return { ok: true as const }
}

/** Boot: lê o registro, adota pids vivos e marca como encerrados os que morreram com o Jarvis fora. */
export function init() {
  if (booted) return
  booted = true
  mkdirSync(devtoolsConfig().procsDir, { recursive: true })
  let saved: ProcRecord[] = []
  try {
    const raw = JSON.parse(readFileSync(registry(), 'utf8'))
    saved = Array.isArray(raw) ? raw : []
  } catch {
    /* primeiro boot */
  }
  for (const r of saved) {
    if (!r?.id) continue
    records.set(r.id, r)
    const same = !r.startTicks || startTicks(r.pid ?? 0) === r.startTicks
    if (recAlive(r)) {
      if (pidAlive(r.pid) && same) {
        adopted.add(r.id)
        watchPortInLog(r)
        scheduleOneShotTimeout(r)
      } else {
        r.status = 'exited'
        r.exitCode = null
        r.endedAt = Date.now()
      }
    } else if (r.status === 'killed' && r.pid && same && groupAlive(r.pid)) {
      // parado pouco antes do restart e o SIGKILL de reforço não chegou a sair
      try {
        process.kill(-r.pid, 'SIGKILL')
      } catch {
        /* sem permissão ou já morreu */
      }
    }
  }
  save()
  setInterval(() => {
    for (const id of adopted) {
      const r = records.get(id)
      if (!r || !recAlive(r)) adopted.delete(id)
      else if (!pidAlive(r.pid)) markEnded(r, 'exited', null)
    }
  }, ADOPT_POLL_MS).unref()
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

async function toView(r: ProcRecord): Promise<Proc> {
  const { startTicks: _, ...rest } = r
  let status: ProcStatus = r.status
  let exposed: boolean | null = null
  if (recAlive(r) && r.port) {
    const up = await portUp(r.port).catch(() => false)
    status = up ? 'up' : 'starting'
    const host = devtoolsConfig().hooks?.publicHost?.() ?? null
    if (up && host) exposed = await portUp(r.port, host).catch(() => false)
  }
  return { ...rest, status, exposed }
}

async function externals(managedPorts: Set<number>): Promise<Proc[]> {
  const protos = devtoolsConfig().hooks?.prototypes
  if (!protos) return []
  try {
    return (await protos.list())
      .filter((x) => x.port && !managedPorts.has(x.port))
      .map((x) => ({
        id: `ext-${x.port}`,
        external: true as const,
        project: protos.project,
        subproject: x.app,
        cwd: x.path,
        cmd: null,
        mode: 'serve' as const,
        label: x.app,
        pid: null,
        startedAt: null,
        port: x.port,
        status: x.up ? 'up' : 'down',
        exitCode: null,
        endedAt: null,
        exposed: null,
      }))
  } catch {
    return []
  }
}

const rank = (p: Proc) => (ALIVE.has(p.status) && !p.external ? 0 : p.external ? 1 : 2)

/** Gerenciados + protótipos de porta fixa sem gerenciado na mesma porta. Vivos, externos, encerrados. */
export async function list(project?: string): Promise<Proc[]> {
  const recs = [...records.values()].filter((r) => !project || r.project === project)
  const managed = await Promise.all(recs.map(toView))
  const livePorts = new Set([...records.values()].filter((r) => recAlive(r) && r.port).map((r) => r.port!))
  const ext = !project || project === devtoolsConfig().hooks?.prototypes?.project ? await externals(livePorts) : []
  return [...managed, ...ext].sort((a, b) => rank(a) - rank(b) || (b.startedAt ?? 0) - (a.startedAt ?? 0))
}

/** Só os gerenciados vivos, agrupados por projeto (para `GET /api/projects`). */
export async function liveByProject(): Promise<Map<string, Proc[]>> {
  const out = new Map<string, Proc[]>()
  const views = await Promise.all([...records.values()].filter(recAlive).map(toView))
  for (const p of views.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))) out.set(p.project, [...(out.get(p.project) ?? []), p])
  return out
}

/** Total de linhas por contagem incremental (o log de um dev server cresce por dias). */
const lineCache = new Map<string, { size: number; lines: number; partial: boolean }>()

async function countLines(id: string, size: number): Promise<number> {
  let c = lineCache.get(id)
  if (!c || size < c.size) c = { size: 0, lines: 0, partial: false }
  if (size > c.size) {
    const fh = await open(logFile(id), 'r')
    try {
      const buf = Buffer.alloc(256 * 1024)
      let pos = c.size
      let last = -1
      while (pos < size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - pos), pos)
        if (!bytesRead) break
        for (let i = 0; i < bytesRead; i++) if (buf[i] === 10) c.lines++
        last = buf[bytesRead - 1]
        pos += bytesRead
      }
      c.size = pos
      c.partial = last !== 10
    } finally {
      await fh.close()
    }
  }
  lineCache.set(id, c)
  return c.lines + (c.partial ? 1 : 0)
}

export async function tail(id: string, lines = 200): Promise<{ log: string[]; lines: number }> {
  const n = Math.min(2000, Math.max(1, Math.floor(lines) || 200))
  try {
    const { size } = await stat(logFile(id))
    const bytes = Math.min(size, Math.max(TAIL_BYTES, n * 256))
    const fh = await open(logFile(id), 'r')
    let text: string
    try {
      const buf = Buffer.alloc(bytes)
      const { bytesRead } = await fh.read(buf, 0, bytes, size - bytes)
      text = buf.subarray(0, bytesRead).toString('utf8')
    } finally {
      await fh.close()
    }
    let all = text.replace(ANSI_RE, '').split('\n')
    if (bytes < size) all = all.slice(1) // primeira linha veio cortada
    if (all.at(-1) === '') all.pop()
    const log = all.slice(-n).map((l) => l.replace(/\r$/, '').split('\r').at(-1)!)
    return { log, lines: await countLines(id, size) }
  } catch {
    return { log: [], lines: 0 }
  }
}

export async function get(id: string, lines?: number): Promise<(Proc & { log: string[]; lines: number }) | null> {
  const r = records.get(id)
  if (!r) return null
  const [view, t] = await Promise.all([toView(r), tail(id, lines)])
  return { ...view, ...t }
}
