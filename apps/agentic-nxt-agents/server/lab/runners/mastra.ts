// Runner do workflow completo: Mastra local (`pnpm nx run nxt-agents:dev` na raiz do
// nxtapp-vps da versão escolhida) como processo gerenciado numa porta alternativa, e a
// mesma sequência do n8n: create-run → start-async → poll de runs/<runId>.
//
// Nunca usa banco de produção: o `DATABASE_URL` tem de apontar para localhost (o
// Postgres do `docker/dev`), e a recusa acontece antes de qualquer processo ou run.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { portUp, type procs as Procs } from '@agentic-os/devtools'
import type { Roots } from '@agentic-os/nxt-domain'
import { lastChangeOf } from '../../works/git.js'
import { LabError, type RunInput, type Runner, type TargetOption } from '../types.js'
import { coerceNumbers, weeksLeft } from './script-worker.js'

const APP_DIR = 'apps/nxt-agents'
/** Arquivos que o `mastra dev` carrega sozinho (dotenv não sobrescreve o que já vem no env). */
const ENV_FILES = ['.env', '.env.development', '.env.local']
export const MASTRA_BASE_PORT = 4311
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

// --- guarda do banco -----------------------------------------------------------------

export type DbCheck = { ok: true; host: string; port: number } | { ok: false; reason: string }

/** `DATABASE_URL` só vale se for Postgres em localhost; qualquer outro host é recusado. */
export function checkDatabaseUrl(url: string | undefined): DbCheck {
  if (!url?.trim()) return { ok: false, reason: 'DATABASE_URL ausente' }
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return { ok: false, reason: 'DATABASE_URL não é uma URL válida' }
  }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return { ok: false, reason: `DATABASE_URL com protocolo ${u.protocol} (esperado postgresql:)` }
  if (!LOCAL_HOSTS.has(u.hostname)) return { ok: false, reason: `DATABASE_URL aponta para ${u.hostname}, que não é local — o Lab nunca usa banco de produção` }
  // `?host=` do libpq troca o host de verdade (socket ou outro servidor)
  const override = u.searchParams.get('host') ?? u.searchParams.get('hostaddr')
  if (override && !LOCAL_HOSTS.has(override)) return { ok: false, reason: `DATABASE_URL redireciona para ${override} via parâmetro host — recusado` }
  return { ok: true, host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port || 5432) }
}

// --- env do Mastra ---------------------------------------------------------------------

function readEnv(file: string): Record<string, string> {
  try {
    return parseEnv(readFileSync(file, 'utf8')) as Record<string, string>
  } catch {
    return {}
  }
}

export type MastraEnv = {
  vars: Record<string, string>
  /** De onde veio cada chave obrigatória (para a mensagem de erro). */
  from: { OPENROUTER_API_KEY?: string; DATABASE_URL?: string }
}

/**
 * Env do Mastra para uma raiz: o `.env` do `apps/nxt-agents` da raiz (worktree) e,
 * no que faltar, o da main (o `.env` não é versionado, então o worktree costuma não
 * ter). A chave do modelo também pode vir do env do server.
 */
export function mastraEnv(root: string, mainRoot: string, processEnv: NodeJS.ProcessEnv = process.env): MastraEnv {
  const own = readEnv(join(root, APP_DIR, '.env'))
  const main = root === mainRoot ? {} : readEnv(join(mainRoot, APP_DIR, '.env'))
  const from: MastraEnv['from'] = {}
  const pick = (k: 'OPENROUTER_API_KEY' | 'DATABASE_URL') => {
    if (own[k]) return (from[k] = join(root, APP_DIR, '.env')), own[k]
    if (main[k]) return (from[k] = join(mainRoot, APP_DIR, '.env')), main[k]
    if (k === 'OPENROUTER_API_KEY' && processEnv[k]) return (from[k] = 'env do server'), processEnv[k]!
    return undefined
  }
  const vars: Record<string, string> = {}
  for (const k of ['OPENROUTER_API_KEY', 'DATABASE_URL'] as const) {
    const v = pick(k)
    if (v) vars[k] = v
  }
  return { vars, from }
}

export type Preflight = { ok: true; env: Record<string, string> } | { ok: false; status: 422 | 503; problems: string[] }

/**
 * Pré-condições do Mastra local, checadas antes de subir processo ou gravar run:
 * chave do modelo, `DATABASE_URL` local (em todos os `.env` que o `mastra dev` lê) e
 * o Postgres respondendo.
 */
export async function preflight(
  roots: Roots,
  mainRoots: Roots,
  opts: { processEnv?: NodeJS.ProcessEnv; dataDir: string; portUp?: (port: number, host: string) => Promise<boolean> },
): Promise<Preflight> {
  const root = roots.mastra
  if (!existsSync(join(root, APP_DIR, 'package.json'))) return { ok: false, status: 422, problems: [`${APP_DIR} não existe em ${root}`] }
  const { vars, from } = mastraEnv(root, mainRoots.mastra, opts.processEnv)
  const problems: string[] = []
  // qualquer DATABASE_URL não-local que o mastra dev possa ler derruba a geração
  for (const f of ENV_FILES) {
    const v = readEnv(join(root, APP_DIR, f)).DATABASE_URL
    const c = v ? checkDatabaseUrl(v) : null
    if (c && !c.ok) return { ok: false, status: 422, problems: [`${c.reason} (${join(root, APP_DIR, f)})`] }
  }
  const db = checkDatabaseUrl(vars.DATABASE_URL)
  if (!db.ok && vars.DATABASE_URL) return { ok: false, status: 422, problems: [`${db.reason} (${from.DATABASE_URL})`] }
  if (!vars.OPENROUTER_API_KEY) problems.push(`falta a chave do modelo: OPENROUTER_API_KEY não está em ${join(root, APP_DIR, '.env')} nem no env do server`)
  if (!db.ok) problems.push(`falta o banco de desenvolvimento: DATABASE_URL não está em ${join(root, APP_DIR, '.env')} (sem ele as skills não carregam)`)
  else if (!(await (opts.portUp ?? portUp)(db.port, db.host)))
    problems.push(`o Postgres de desenvolvimento não responde em ${db.host}:${db.port} — suba o docker/dev do nxtapp-vps (docker compose -f docker/dev/docker-compose.dev.yaml up -d postgres-dev; nunca make dev)`)
  if (problems.length) return { ok: false, status: 503, problems }

  const skills = [join(root, '.data', 'skills'), join(mainRoots.mastra, '.data', 'skills')].find((d) => existsSync(d))
  const workspace = join(opts.dataDir, 'lab', 'mastra-workspace', hashOf(root))
  mkdirSync(workspace, { recursive: true })
  return {
    ok: true,
    env: {
      ...vars,
      WORKSPACE_DIR: workspace,
      ...(skills ? { SKILLS_LOCAL_DIR: skills } : {}),
      MASTRA_TELEMETRY_DISABLED: '1',
      NX_TUI: 'false',
      NX_DAEMON: 'false',
    },
  }
}

const hashOf = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10)
const shq = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

// --- processo gerenciado ----------------------------------------------------------------

export type MastraDeps = {
  procs: typeof Procs
  dataDir: string
  mainRoots: Roots
  fetch?: typeof fetch
  processEnv?: NodeJS.ProcessEnv
  portUp?: (port: number, host?: string) => Promise<boolean>
  /** Teto para o Mastra responder depois de subir (default 300s). */
  readyTimeoutMs?: number
  /** Teto de um run (default 10 min) e intervalo do poll (default 2s). */
  runTimeoutMs?: number
  pollMs?: number
  /** Última alteração da raiz (commit à frente da main ou arquivo não commitado); default `lastChangeOf`. */
  lastChange?: (root: string) => Promise<string | undefined>
}

const ALIVE = new Set(['starting', 'up', 'running'])
/**
 * Compila os pacotes de script (todo projeto menos o `nxt-agents`; `main: dist/`) antes do `mastra dev`: o
 * Mastra só sobe com todos compilados, e o dist velho geraria o treino antigo. O cache do
 * Nx deixa isso quase instantâneo quando nada mudou.
 */
export const MASTRA_START = `NX_TUI=false pnpm nx run-many -t build --exclude=nxt-agents --outputStyle=static && exec pnpm nx run nxt-agents:dev --outputStyle=static`
/** Prazo para o Mastra responder depois de subir (compilar + montar o servidor). */
export const MASTRA_READY_MS = 300_000
const labelOf = (root: string) => `lab-mastra ${root}`

/**
 * Mastra local da raiz: reaproveita o processo vivo do Lab ou sobe um novo na
 * primeira porta livre a partir de 4311. O env (com segredos) vai num arquivo 0600 em
 * `DATA_DIR/lab`, nunca na linha de comando (que fica no log do processo).
 */
export async function ensureMastra(root: string, env: Record<string, string>, deps: MastraDeps): Promise<string> {
  const up = deps.portUp ?? portUp
  const f = deps.fetch ?? fetch
  const readyMs = deps.readyTimeoutMs ?? MASTRA_READY_MS
  const ready = async (base: string) => {
    try {
      return (await f(`${base}/api/workflows`, { signal: AbortSignal.timeout(3000) })).ok
    } catch {
      return false
    }
  }
  const waitReady = async (base: string, deadline: number) => {
    while (Date.now() < deadline) {
      if (await ready(base)) return true
      await sleep(deps.pollMs ?? 2000)
    }
    return false
  }

  const all = await deps.procs.list()
  const live = all.find((p) => p.label === labelOf(root) && ALIVE.has(String(p.status)) && p.port)
  if (live?.port) {
    const base = `http://127.0.0.1:${live.port}`
    const startedAt = typeof live.startedAt === 'number' ? live.startedAt : 0
    // código da raiz mudou depois que o Mastra subiu (dist dos scripts velho) = reinicia
    const changed = Date.parse((await (deps.lastChange ?? lastChangeOf)(root).catch(() => undefined)) ?? '') || 0
    const stale = changed > startedAt
    // reaproveita só se está em dia e responde (ou ainda está dentro do prazo de subir); travado = reinicia
    if (!stale && ((await waitReady(base, Math.min(Date.now() + readyMs, startedAt + readyMs))) || (await ready(base)))) return base
    await Promise.resolve(deps.procs.stop(live.id)).catch(() => {})
  }

  const taken = new Set(all.filter((p) => ALIVE.has(String(p.status)) && p.id !== live?.id).map((p) => p.port))
  let port = MASTRA_BASE_PORT
  while (taken.has(port) || (await up(port))) port++
  const envFile = join(deps.dataDir, 'lab', 'mastra-env', `${hashOf(root)}.env`)
  mkdirSync(join(deps.dataDir, 'lab', 'mastra-env'), { recursive: true })
  writeFileSync(envFile, Object.entries({ ...env, PORT: String(port) }).map(([k, v]) => `export ${k}=${shq(v)}`).join('\n') + '\n', { mode: 0o600 })

  const started = await deps.procs.start({
    project: 'nxtapp-vps',
    cwd: root,
    cmd: `set -a && . ${shq(envFile)} && set +a && ${MASTRA_START}`,
    mode: 'serve',
    label: labelOf(root),
    port,
  })
  const base = `http://127.0.0.1:${port}`
  if (await waitReady(base, Date.now() + readyMs)) return base
  // não deixa um processo travado para a próxima tentativa reaproveitar
  if (started && typeof (started as { id?: unknown }).id === 'string') await Promise.resolve(deps.procs.stop((started as { id: string }).id)).catch(() => {})
  throw new LabError(`o Mastra local não respondeu em ${base} em ${readyMs / 1000}s — o processo foi encerrado; veja o log do processo "${labelOf(root)}" e tente de novo`, 503)
}

export type MastraState = 'parado' | 'subindo' | 'no ar' | 'travado'
export type MastraStatus = { root: string; state: MastraState; procId?: string; port?: number; startedAt?: string; url?: string; log: string[] }

const liveOf = async (root: string, deps: Pick<MastraDeps, 'procs'>) =>
  (await deps.procs.list()).find((p) => p.label === labelOf(root) && ALIVE.has(String(p.status)) && p.port)

/** Estado do Mastra do Lab desta raiz, com o fim do log (para diagnosticar sem abrir o host). */
export async function mastraStatus(root: string, deps: Pick<MastraDeps, 'procs' | 'fetch' | 'readyTimeoutMs'>, logLines = 40): Promise<MastraStatus> {
  const live = await liveOf(root, deps)
  if (!live?.port) return { root, state: 'parado', log: [] }
  const url = `http://127.0.0.1:${live.port}`
  let ok = false
  try {
    ok = (await (deps.fetch ?? fetch)(`${url}/api/workflows`, { signal: AbortSignal.timeout(3000) })).ok
  } catch {
    ok = false
  }
  const startedAt = typeof live.startedAt === 'number' ? live.startedAt : 0
  const state: MastraState = ok ? 'no ar' : Date.now() - startedAt > (deps.readyTimeoutMs ?? MASTRA_READY_MS) ? 'travado' : 'subindo'
  const log = await deps.procs.tail(live.id, logLines).then((t) => t.log, () => [])
  return { root, state, procId: live.id, port: live.port, startedAt: startedAt ? new Date(startedAt).toISOString() : undefined, url, log }
}

/** Encerra o Mastra do Lab desta raiz (se houver). */
export async function stopMastra(root: string, deps: Pick<MastraDeps, 'procs'>): Promise<boolean> {
  const live = await liveOf(root, deps)
  if (!live) return false
  await Promise.resolve(deps.procs.stop(live.id))
  return true
}

/** Derruba, recompila os scripts e sobe de novo; espera responder (ou explica por que não). */
export async function restartMastra(root: string, env: Record<string, string>, deps: MastraDeps): Promise<MastraStatus> {
  await stopMastra(root, deps)
  await ensureMastra(root, env, deps)
  return mastraStatus(root, deps)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// --- cliente HTTP (mesma sequência do n8n) ---------------------------------------------

type RunStatusBody = { status?: string; result?: Record<string, unknown>; error?: { message?: string } | string }

export async function callWorkflow(
  base: string,
  workflowId: string,
  inputData: Record<string, unknown>,
  opts: { fetch?: typeof fetch; pollMs?: number; timeoutMs?: number; onRunId?: (runId: string) => void } = {},
): Promise<Record<string, unknown>> {
  const f = opts.fetch ?? fetch
  const json = async (r: Response, what: string) => {
    if (!r.ok) throw new LabError(`Mastra ${what}: HTTP ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`, 502)
    return (await r.json()) as Record<string, unknown>
  }
  const url = `${base}/api/workflows/${encodeURIComponent(workflowId)}`
  const created = await json(await f(`${url}/create-run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), 'create-run')
  const runId = String(created.runId ?? '')
  if (!runId) throw new LabError('Mastra create-run não devolveu runId', 502)
  opts.onRunId?.(runId)
  await json(
    await f(`${url}/start-async?runId=${encodeURIComponent(runId)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inputData }) }),
    'start-async',
  )
  const deadline = Date.now() + (opts.timeoutMs ?? 600_000)
  for (;;) {
    const body = (await json(await f(`${url}/runs/${encodeURIComponent(runId)}`, { headers: { accept: 'application/json' } }), 'runs')) as RunStatusBody
    if (body.status === 'success') return body.result ?? {}
    if (body.status === 'failed' || body.status === 'canceled' || body.status === 'bailed') {
      const msg = typeof body.error === 'string' ? body.error : body.error?.message
      throw new LabError(`workflow ${workflowId} terminou como ${body.status}: ${msg ?? 'sem mensagem'}`, 502)
    }
    if (Date.now() > deadline) throw new LabError(`workflow ${workflowId}: run ${runId} passou de ${(opts.timeoutMs ?? 600_000) / 1000}s (status ${body.status})`, 502)
    await sleep(opts.pollMs ?? 2000)
  }
}

/** `inputData` do workflow: o mesmo shape que o n8n manda (schemas do Mastra descartam o que sobra). */
export function workflowInput(input: RunInput, today = input.today ?? new Date().toISOString().slice(0, 10)): Record<string, unknown> {
  const anamnese = coerceNumbers(input.anamnese)
  if (input.product === 'running' && anamnese.modo === 'prova' && typeof anamnese.dataProva === 'string') {
    // a S1 começa em `today`: na semana N do ciclo faltam N-1 semanas a menos
    const w = weeksLeft(anamnese.dataProva, today, input.semana)
    if (w) anamnese.semanasAteProva = w
  }
  return {
    anamnese,
    semana: input.semana,
    seed: input.seed,
    ...(input.userId ? { userId: input.userId } : {}),
    includeWarmup: input.includeWarmup,
    includeMobility: input.includeMobility,
    mobilityMinutes: input.mobilityMinutes,
  }
}

// --- custo real ---------------------------------------------------------------------------
//
// O Mastra local registra cada chamada de LLM como um span `model_generation` no trace do
// run (Observability + MastraStorageExporter → `mastra_ai_spans` no Postgres de dev),
// exposto por `GET /api/observability/traces?runId=` e `/traces/:traceId`. O custo de uma
// chamada é o que o provedor devolveu (OpenRouter: `providerMetadata.openrouter.usage.cost`)
// ou o `estimatedCost` que o próprio Mastra gravou; sem nenhum dos dois, o run fica sem custo.

type Span = { traceId?: string; spanType?: string; attributes?: Record<string, unknown> | null; metadata?: Record<string, unknown> | null; costContext?: { estimatedCost?: number } | null }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? Number(v) : undefined)
const at = (o: unknown, ...path: string[]): unknown => path.reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o)

/** Custo registrado de uma chamada de LLM (span `model_generation`); `undefined` se não houver. */
export function spanCost(s: Span): number | undefined {
  const a = s.attributes ?? {}
  return [
    at(a, 'providerMetadata', 'openrouter', 'usage', 'cost'),
    at(a, 'usage', 'cost'),
    at(a, 'usage', 'costUsd'),
    at(a, 'cost'),
    at(a, 'costUsd'),
    at(a, 'costContext', 'estimatedCost'),
    at(s.costContext, 'estimatedCost'),
    at(s.metadata, 'cost'),
    at(s.metadata, 'costUsd'),
  ]
    .map(num)
    .find((v) => v !== undefined)
}

export const isModelSpan = (s: Span) => /model[_-]?generation/i.test(String(s.spanType ?? ''))

/**
 * Soma das chamadas de LLM do run no Mastra local. `null` = o trace do run não foi achado
 * (sem storage/observabilidade); `costUsd` ausente = há chamada sem custo registrado.
 */
export async function traceCost(
  base: string,
  runId: string,
  opts: { fetch?: typeof fetch; retries?: number; waitMs?: number } = {},
): Promise<{ calls: number; costUsd?: number } | null> {
  const f = opts.fetch ?? fetch
  const get = async (path: string) => {
    try {
      const r = await f(`${base}/api${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) })
      return r.ok ? ((await r.json()) as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  const spansOf = (b: Record<string, unknown> | null) => (Array.isArray(b?.spans) ? (b!.spans as Span[]) : Array.isArray(b?.traces) ? (b!.traces as Span[]) : [])
  // o exportador grava em lote: o trace pode aparecer um pouco depois do fim do run
  for (let i = 0; i <= (opts.retries ?? 3); i++) {
    const roots = spansOf(await get(`/observability/traces?runId=${encodeURIComponent(runId)}&perPage=10`))
    const ids = [...new Set(roots.map((s) => s.traceId).filter((x): x is string => !!x))]
    if (ids.length) {
      const spans = (await Promise.all(ids.map((id) => get(`/observability/traces/${encodeURIComponent(id)}`)))).flatMap(spansOf)
      const calls = spans.filter(isModelSpan)
      const costs = calls.map(spanCost)
      if (costs.some((c) => c === undefined)) return { calls: calls.length }
      return { calls: calls.length, costUsd: Math.round(costs.reduce<number>((n, c) => n + c!, 0) * 1e6) / 1e6 }
    }
    if (i < (opts.retries ?? 3)) await sleep(opts.waitMs ?? 1500)
  }
  return null
}

/**
 * Custo real do run: o que o resultado informar, senão a soma das chamadas de LLM do
 * trace. Workflow `-free` sem trace roda só scripts: zero. Senão, ausente (nunca estimado).
 */
export function costOf(result: Record<string, unknown>, target: TargetOption, trace: { costUsd?: number } | null): number | undefined {
  const usage = result.usage as { costUsd?: number; cost?: number } | undefined
  const c = num(result.costUsd) ?? num(usage?.costUsd) ?? num(usage?.cost)
  if (c !== undefined) return c
  if (trace) return trace.costUsd
  return target.free ? 0 : undefined
}

export function createMastraRunner(deps: MastraDeps): Runner {
  return async (input, target, roots) => {
    const pf = await preflight(roots, deps.mainRoots, { processEnv: deps.processEnv, dataDir: deps.dataDir, portUp: deps.portUp })
    if (!pf.ok) throw new LabError(pf.problems.join('; '), pf.status)
    const base = await ensureMastra(roots.mastra, pf.env, deps)
    let runId = ''
    const result = await callWorkflow(base, target.id, workflowInput(input), { fetch: deps.fetch, pollMs: deps.pollMs, timeoutMs: deps.runTimeoutMs, onRunId: (id) => (runId = id) })
    if (typeof result.markdown !== 'string' || !result.markdown) throw new LabError(`workflow ${target.id} terminou sem markdown`, 502)
    const trace = runId ? await traceCost(base, runId, { fetch: deps.fetch, waitMs: deps.pollMs }) : null
    const costUsd = costOf(result, target, trace)
    return {
      markdown: result.markdown,
      json: result.json ?? null,
      seed: typeof result.seed === 'number' ? result.seed : input.seed,
      ...(costUsd !== undefined ? { costUsd } : {}),
      ...(costUsd === undefined ? { warnings: [trace ? `custo não registrado em ${trace.calls} chamada(s) de LLM do trace` : 'custo não registrado: trace do run não encontrado no Mastra local'] } : {}),
    }
  }
}
