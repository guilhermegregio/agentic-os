import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Roots } from '@agentic-os/nxt-domain'
import type { TargetOption } from '../types.js'
import { callWorkflow, checkDatabaseUrl, createMastraRunner, ensureMastra, mastraStatus, preflight, restartMastra, stopMastra, workflowInput, type MastraDeps } from './mastra.js'

const tmp = mkdtempSync(join(tmpdir(), 'lab-mastra-'))
after(() => rmSync(tmp, { recursive: true, force: true }))

/** Raiz falsa do nxtapp-vps com `apps/nxt-agents/<arquivo>` = env. */
function fakeRoot(name: string, envs: Record<string, string> = {}): string {
  const root = join(tmp, name)
  mkdirSync(join(root, 'apps/nxt-agents'), { recursive: true })
  writeFileSync(join(root, 'apps/nxt-agents/package.json'), '{}')
  for (const [file, body] of Object.entries(envs)) writeFileSync(join(root, 'apps/nxt-agents', file), body)
  return root
}
const roots = (mastra: string): Roots => ({ app: '/a', mastra, agents: '/g' })
const target: TargetOption = { kind: 'mastra', id: 'generate-microcycle-weight-training-free', label: 'w', group: 'g', addons: true, product: 'weight-training', free: true }
const input = { product: 'weight-training' as const, anamnese: { weeklyDays: '4' }, semana: 1, seed: 4242, includeWarmup: true, includeMobility: false, mobilityMinutes: 10 as const }

test('DATABASE_URL: só Postgres em localhost passa', () => {
  assert.equal(checkDatabaseUrl('postgresql://u:p@localhost:5432/mastra_dev').ok, true)
  assert.deepEqual(checkDatabaseUrl('postgres://u:p@127.0.0.1/db'), { ok: true, host: '127.0.0.1', port: 5432 })
  assert.equal(checkDatabaseUrl('postgresql://u:p@[::1]:5433/db').ok, true)
  for (const bad of [
    'postgresql://u:p@db.abcd.supabase.co:5432/postgres',
    'postgresql://u:p@10.0.0.5:5432/mastra',
    'postgresql://u:p@postgres-dev:5432/mastra_dev',
    'postgresql://u:p@localhost:5432/db?host=prod.example.com',
    'mysql://u:p@localhost/db',
  ])
    assert.equal(checkDatabaseUrl(bad).ok, false, bad)
  assert.match((checkDatabaseUrl('postgresql://u:p@prod.example.com/db') as { reason: string }).reason, /não é local/)
  assert.equal(checkDatabaseUrl(undefined).ok, false)
})

test('preflight recusa DATABASE_URL não-local em qualquer .env que o mastra dev lê', async () => {
  const root = fakeRoot('prod', { '.env': 'OPENROUTER_API_KEY=k\nDATABASE_URL=postgresql://u:p@localhost:5432/dev\n', '.env.local': 'DATABASE_URL=postgresql://u:p@prod.example.com:5432/db\n' })
  const pf = await preflight(roots(root), roots(root), { dataDir: tmp, portUp: async () => true })
  assert.equal(pf.ok, false)
  if (!pf.ok) {
    assert.equal(pf.status, 422)
    assert.match(pf.problems[0], /prod\.example\.com.*nunca usa banco de produção/)
  }
})

test('preflight diz o que falta: chave do modelo, banco e Postgres no ar', async () => {
  const empty = fakeRoot('vazio')
  const pf = await preflight(roots(empty), roots(empty), { dataDir: tmp, processEnv: {}, portUp: async () => true })
  assert.equal(pf.ok, false)
  if (!pf.ok) {
    assert.equal(pf.problems.length, 2)
    assert.match(pf.problems[0], /OPENROUTER_API_KEY/)
    assert.match(pf.problems[1], /DATABASE_URL/)
  }
  const down = fakeRoot('pg-down', { '.env': 'OPENROUTER_API_KEY=k\nDATABASE_URL=postgresql://u:p@localhost:5999/dev\n' })
  const pf2 = await preflight(roots(down), roots(down), { dataDir: tmp, portUp: async () => false })
  assert.equal(pf2.ok, false)
  if (!pf2.ok) assert.match(pf2.problems[0], /não responde em localhost:5999.*nunca make dev/)
})

test('worktree sem .env herda chave e banco da main; env sai com WORKSPACE_DIR fora do repo', async () => {
  const main = fakeRoot('main', { '.env': 'OPENROUTER_API_KEY=k-main\nDATABASE_URL=postgresql://u:p@localhost:5432/dev\n' })
  const wt = fakeRoot('wt')
  const pf = await preflight(roots(wt), roots(main), { dataDir: tmp, portUp: async () => true })
  assert.equal(pf.ok, true)
  if (pf.ok) {
    assert.equal(pf.env.OPENROUTER_API_KEY, 'k-main')
    assert.ok(pf.env.WORKSPACE_DIR.startsWith(join(tmp, 'lab', 'mastra-workspace')))
  }
})

test('runner do Mastra recusa banco não-local antes de subir processo', async () => {
  const root = fakeRoot('prod-only', { '.env': 'OPENROUTER_API_KEY=k\nDATABASE_URL=postgresql://u:p@prod.example.com:5432/db\n' })
  let started = 0
  let fetched = 0
  const deps = {
    procs: { list: async () => [], start: async () => (started++, {}) },
    dataDir: tmp,
    mainRoots: roots(root),
    fetch: (async () => (fetched++, new Response('{}'))) as typeof fetch,
    portUp: async () => true,
  } as unknown as MastraDeps
  await assert.rejects(createMastraRunner(deps)(input, target, roots(root)), /não é local/)
  assert.equal(started, 0)
  assert.equal(fetched, 0)
})

test('callWorkflow faz create-run → start-async → poll até success (mesma sequência do n8n)', async () => {
  const calls: string[] = []
  let polls = 0
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url.replace('http://m', '')}`)
    if (url.endsWith('/create-run')) return Response.json({ runId: 'r1' })
    if (url.includes('/start-async')) {
      assert.deepEqual(JSON.parse(String(init?.body)).inputData.semana, 1)
      return Response.json({ message: 'started' })
    }
    return Response.json(++polls < 2 ? { status: 'running' } : { status: 'success', result: { markdown: '# S1', json: { workouts: [] }, seed: 4242 } })
  }) as typeof fetch
  const res = await callWorkflow('http://m', 'generate-microcycle-weight-training-free', workflowInput(input), { fetch: fake, pollMs: 1 })
  assert.equal(res.markdown, '# S1')
  assert.deepEqual(calls, [
    'POST /api/workflows/generate-microcycle-weight-training-free/create-run',
    'POST /api/workflows/generate-microcycle-weight-training-free/start-async?runId=r1',
    'GET /api/workflows/generate-microcycle-weight-training-free/runs/r1',
    'GET /api/workflows/generate-microcycle-weight-training-free/runs/r1',
  ])
  const failing = (async (url: string) =>
    url.endsWith('/create-run') ? Response.json({ runId: 'r2' }) : url.includes('start-async') ? Response.json({}) : Response.json({ status: 'failed', error: { message: 'Input inválido' } })) as typeof fetch
  await assert.rejects(callWorkflow('http://m', 'w', {}, { fetch: failing, pollMs: 1 }), /terminou como failed: Input inválido/)
})

test('workflowInput converte respostas numéricas e calcula semanas até a prova', () => {
  assert.equal(workflowInput(input).anamnese && (workflowInput(input).anamnese as Record<string, unknown>).weeklyDays, 4)
  const run = workflowInput({ ...input, product: 'running', anamnese: { modo: 'prova', dataProva: '2026-12-25', frequencia: '4' } }, '2026-10-30')
  assert.deepEqual(run.anamnese, { modo: 'prova', dataProva: '2026-12-25', frequencia: 4, semanasAteProva: 8 })
})

test('ensureMastra: processo vivo que responde é reaproveitado', async () => {
  const started: unknown[] = []
  const stopped: string[] = []
  const deps = {
    procs: {
      list: async () => [{ id: 'p1', label: `lab-mastra /r`, status: 'running', port: 4312, startedAt: Date.now() - 86_400_000 }],
      start: async (x: unknown) => (started.push(x), { id: 'p2' }),
      stop: (id: string) => void stopped.push(id),
    },
    dataDir: tmp,
    mainRoots: {},
    fetch: (async () => new Response('{}')) as typeof fetch,
    portUp: async () => false,
    readyTimeoutMs: 50,
    pollMs: 5,
  } as unknown as MastraDeps
  assert.equal(await ensureMastra('/r', {}, deps), 'http://127.0.0.1:4312')
  assert.deepEqual([started.length, stopped], [0, []])
})

test('ensureMastra: processo travado (sem abrir a porta depois do prazo) é encerrado e um novo sobe', async () => {
  const started: { port: number }[] = []
  const stopped: string[] = []
  const deps = {
    procs: {
      list: async () => [{ id: 'p1', label: `lab-mastra /r`, status: 'starting', port: 4312, startedAt: Date.now() - 86_400_000 }],
      start: async (x: { port: number }) => (started.push(x), { id: 'p2' }),
      stop: (id: string) => void stopped.push(id),
    },
    dataDir: tmp,
    mainRoots: {},
    // só o processo novo (4311) responde
    fetch: (async (url: string) => (url.includes(':4311') ? new Response('{}') : Promise.reject(new Error('ECONNREFUSED')))) as unknown as typeof fetch,
    portUp: async () => false,
    readyTimeoutMs: 50,
    pollMs: 5,
  } as unknown as MastraDeps
  assert.equal(await ensureMastra('/r', {}, deps), 'http://127.0.0.1:4311')
  assert.deepEqual(stopped, ['p1'])
  assert.equal(started[0].port, 4311)
})

test('ensureMastra: processo novo que não responde no prazo é encerrado (não fica para a próxima tentativa)', async () => {
  const stopped: string[] = []
  const deps = {
    procs: { list: async () => [], start: async () => ({ id: 'p9' }), stop: (id: string) => void stopped.push(id) },
    dataDir: tmp,
    mainRoots: {},
    fetch: (async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch,
    portUp: async () => false,
    readyTimeoutMs: 30,
    pollMs: 5,
  } as unknown as MastraDeps
  await assert.rejects(ensureMastra('/r', {}, deps), /foi encerrado/)
  assert.deepEqual(stopped, ['p9'])
})

test('restartMastra: derruba o processo da raiz e sobe outro compilando os scripts', async () => {
  const procs: { id: string; label: string; status: string; port: number; startedAt: number }[] = [
    { id: 'p1', label: 'lab-mastra /r', status: 'running', port: 4312, startedAt: Date.now() - 60_000 },
    { id: 'px', label: 'lab-mastra /outra', status: 'running', port: 4311, startedAt: Date.now() - 60_000 },
  ]
  const cmds: string[] = []
  const deps = {
    procs: {
      list: async () => procs.filter((p) => p.status === 'running'),
      start: async (x: { cmd: string; port: number; label: string }) => {
        cmds.push(x.cmd)
        procs.push({ id: 'p2', label: x.label, status: 'running', port: x.port, startedAt: Date.now() })
        return { id: 'p2' }
      },
      stop: (id: string) => {
        const p = procs.find((x) => x.id === id)
        if (p) p.status = 'exited'
      },
      tail: async () => ({ log: ['ready'], lines: 1 }),
    },
    dataDir: tmp,
    mainRoots: {},
    fetch: (async () => new Response('{}')) as typeof fetch,
    portUp: async (port: number) => port === 4311,
    readyTimeoutMs: 50,
    pollMs: 5,
  } as unknown as MastraDeps
  const st = await restartMastra('/r', {}, deps)
  assert.equal(procs.find((p) => p.id === 'p1')?.status, 'exited')
  assert.equal(procs.find((p) => p.id === 'px')?.status, 'running')
  assert.match(cmds[0], /nx run-many -t build --exclude=nxt-agents .*&& exec pnpm nx run nxt-agents:dev/)
  assert.deepEqual([st.state, st.procId, st.port, st.log], ['no ar', 'p2', 4312, ['ready']])
})

test('mastraStatus: parado sem processo; travado depois do prazo sem responder; stopMastra derruba', async () => {
  const procs = [{ id: 'p1', label: 'lab-mastra /r', status: 'running', port: 4312, startedAt: Date.now() - 86_400_000 }]
  const deps = {
    procs: { list: async () => procs.filter((p) => p.status === 'running'), stop: (id: string) => procs.forEach((p) => p.id === id && (p.status = 'exited')), tail: async () => ({ log: ['preso'], lines: 1 }) },
    fetch: (async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch,
    readyTimeoutMs: 1000,
  } as unknown as MastraDeps
  assert.equal((await mastraStatus('/outra', deps)).state, 'parado')
  const st = await mastraStatus('/r', deps)
  assert.deepEqual([st.state, st.log], ['travado', ['preso']])
  assert.equal(await stopMastra('/r', deps), true)
  assert.equal((await mastraStatus('/r', deps)).state, 'parado')
})

test('ensureMastra: código do worktree mudou depois que o Mastra subiu → reinicia sozinho', async () => {
  const startedAt = Date.now() - 3_600_000
  const stopped: string[] = []
  const started: { port: number }[] = []
  const base = {
    procs: {
      list: async () => [{ id: 'p1', label: 'lab-mastra /r', status: 'running', port: 4312, startedAt }],
      start: async (x: { port: number }) => (started.push(x), { id: 'p2' }),
      stop: (id: string) => void stopped.push(id),
    },
    dataDir: tmp,
    mainRoots: {},
    fetch: (async () => new Response('{}')) as typeof fetch,
    portUp: async () => false,
    readyTimeoutMs: 50,
    pollMs: 5,
  }
  // sem mudança depois do start: reaproveita
  assert.equal(await ensureMastra('/r', {}, { ...base, lastChange: async () => new Date(startedAt - 1000).toISOString() } as unknown as MastraDeps), 'http://127.0.0.1:4312')
  assert.deepEqual([stopped, started.length], [[], 0])
  // commit/arquivo depois do start: derruba e sobe de novo
  await ensureMastra('/r', {}, { ...base, lastChange: async () => new Date(startedAt + 60_000).toISOString() } as unknown as MastraDeps)
  assert.deepEqual([stopped, started.length], [['p1'], 1])
})
