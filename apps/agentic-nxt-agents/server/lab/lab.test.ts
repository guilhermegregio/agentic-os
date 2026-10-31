import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import type { Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { Lab, type LabDeps } from './lab.js'
import { specToAnswers } from './presets.js'
import { register } from './routes.js'
import type { FeatureGet } from './sources.js'
import { LabStore, Queue } from './store.js'
import { fakePlan, fakeRules } from './test-kit.js'
import type { GenerateRequest, RunInput, Runner, TargetOption } from './types.js'

const tmp = mkdtempSync(join(tmpdir(), 'lab-'))
after(() => rmSync(tmp, { recursive: true, force: true }))
let n = 0
const dir = () => join(tmp, `d${++n}`)

const main: Roots = { app: '/main/app', mastra: '/main/vps', agents: '/main/agents' }
const wtVps = join(tmp, 'wt-vps')
mkdirSync(wtVps, { recursive: true })

const T = (kind: 'script' | 'mastra', id: string): TargetOption => ({ kind, id, label: id, group: 'g', addons: true, product: 'weight-training' })
const targets = async () => [T('script', 'nxt-lift-advanced-script'), T('mastra', 'generate-microcycle-weight-training-free')]

const scenarios = [
  { id: 'avancado-4x', label: 'Avançado 4x', answers: { skillLevel: 'advanced' }, flags: { includeWarmup: true } },
  { id: 'iniciante-3x', label: 'Iniciante 3x', answers: { skillLevel: 'beginner' }, flags: {} },
]
const fakeGet: FeatureGet = async <T>(path: string) => {
  if (path === '/api/works/w-014') return { id: 'w-014', worktrees: [{ repo: 'mastra', path: wtVps }] } as T
  if (path === '/api/products/weight-training') return { scenarios } as T
  return null
}

/** Runner falso: treino = f(anamnese, seed, raiz) — o trabalho muda só o iniciante. */
const fakeScript: Runner = async (input, _t, roots) => {
  const lvl = String(input.anamnese.skillLevel)
  const changed = roots.mastra === wtVps && lvl === 'beginner'
  return { markdown: `# ${lvl} S${input.semana} seed ${input.seed}${changed ? ' (novo)' : ''}`, json: { workouts: [] }, seed: input.seed, costUsd: 0 }
}

function makeLab(over: Partial<LabDeps> = {}) {
  const store = new LabStore(dir())
  const lab = new Lab({ store, queue: new Queue(2), main, dataDir: tmp, get: fakeGet, runners: { script: fakeScript, mastra: fakeScript }, listTargets: targets, rules: fakeRules, plan: fakePlan, ...over })
  return { store, lab }
}

const input: GenerateRequest['input'] = { product: 'weight-training', anamnese: { skillLevel: 'advanced' }, semana: 1, seed: 4242 }

test('um run pelo script: grava o registro completo em DATA_DIR/runs', async () => {
  const { store, lab } = makeLab()
  const { runIds, done } = await lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'main' }, input })
  await done
  const r = await store.getRun(runIds[0])
  assert.equal(r?.status, 'ok')
  assert.equal(r?.markdown, '# advanced S1 seed 4242')
  assert.equal(r?.product, 'weight-training')
  assert.deepEqual(r?.source, { kind: 'main' })
  assert.equal(typeof r?.durationMs, 'number')
  assert.equal(r?.costUsd, 0)
  assert.ok(r?.shas && r.createdAt)
})

test('Mastra indisponível: erro claro antes de gravar qualquer run', async () => {
  const { store, lab } = makeLab({ preflight: async () => ({ ok: false, status: 503, problems: ['falta a chave do modelo: OPENROUTER_API_KEY'] }) })
  await assert.rejects(lab.generate({ target: { kind: 'mastra', id: 'generate-microcycle-weight-training-free' }, source: { kind: 'main' }, input }), /Mastra local indisponível: falta a chave do modelo/)
  assert.deepEqual(await store.listRuns(), [])
})

test('falha no meio da geração vira run failed com a mensagem, nunca ok', async () => {
  const { store, lab } = makeLab({ runners: { script: async () => Promise.reject(new Error('gerador quebrou')), mastra: fakeScript } })
  const { runIds, done } = await lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'main' }, input })
  await done
  const r = await store.getRun(runIds[0])
  assert.equal(r?.status, 'failed')
  assert.equal(r?.error, 'gerador quebrou')
})

test('versão de um trabalho usa o worktree dele no lugar da main', async () => {
  let seen: Roots | null = null
  const { store, lab } = makeLab({ runners: { script: async (i, t, roots) => ((seen = roots), fakeScript(i, t, roots)), mastra: fakeScript } })
  const { runIds, done } = await lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'worktree', workId: 'w-014' }, input })
  await done
  assert.deepEqual(seen, { ...main, mastra: wtVps })
  const r = await store.getRun(runIds[0])
  assert.equal(r?.workId, 'w-014')
  assert.deepEqual(r?.source, { kind: 'worktree', workId: 'w-014' })
  await assert.rejects(lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'worktree', workId: 'w-404' }, input }), /trabalho w-404 não encontrado/)
})

test('no ar × trabalho: um par por cenário, pairId nos dois runs e veredito no do trabalho', async () => {
  const { store, lab } = makeLab()
  const { runIds, compareId, done } = await lab.generate({
    target: { kind: 'script', id: 'nxt-lift-advanced-script' },
    source: { kind: 'worktree', workId: 'w-014' },
    input,
    batch: { scenarios: ['avancado-4x', 'iniciante-3x'], semanas: [1], compareWithMain: true },
  })
  assert.equal(runIds.length, 4)
  assert.ok(compareId)
  await done
  const runs = await store.listRuns()
  const pairs = new Map<string, typeof runs>()
  for (const r of runs) pairs.set(r.pairId!, [...(pairs.get(r.pairId!) ?? []), r])
  assert.equal(pairs.size, 2)
  for (const pair of pairs.values()) {
    const m = pair.find((r) => r.source.kind === 'main')!
    const w = pair.find((r) => r.source.kind === 'worktree')!
    assert.equal(m.scenarioId, w.scenarioId)
    assert.equal(m.product, 'weight-training')
    assert.equal(w.source.workId, 'w-014')
    assert.equal(m.verdict, undefined)
    // sem nota de validação: igual quando o markdown é o mesmo; diferente fica sem veredito
    assert.equal(w.verdict, w.scenarioId === 'avancado-4x' ? 'igual' : undefined)
  }
  const view = await lab.compareView((await store.getCompare(compareId!))!)
  assert.deepEqual(view.rows.map((r) => [r.scenario.id, r.verdict]), [
    ['avancado-4x', 'igual'],
    ['iniciante-3x', 'diferente'],
  ])
  assert.equal(view.rows[0].main.status, 'ok')
  await assert.rejects(lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'main' }, input, batch: { scenarios: [], semanas: [1], compareWithMain: true } }), /precisa da versão de um trabalho/)
})

test('com nota da validação, o veredito diz se o trabalho melhorou ou piorou', async () => {
  const get: FeatureGet = async <T>(path: string) => {
    const v = /^\/api\/runs\/(.+)\/validation$/.exec(path)
    if (v) return { passRate: 0.5 } as T // trocado abaixo pelo runner
    return fakeGet<T>(path)
  }
  const scores = new Map<string, number>()
  const { store, lab } = makeLab({
    get: async <T>(path: string) => {
      const v = /^\/api\/runs\/(.+)\/validation$/.exec(path)
      if (v) {
        const r = await store.getRun(v[1])
        return { passRate: scores.get(r!.source.kind) ?? 0 } as T
      }
      return get<T>(path)
    },
  })
  scores.set('main', 0.9).set('worktree', 0.7)
  const { done } = await lab.generate({
    target: { kind: 'script', id: 'nxt-lift-advanced-script' },
    source: { kind: 'worktree', workId: 'w-014' },
    input,
    batch: { scenarios: ['iniciante-3x'], semanas: [1], compareWithMain: true },
  })
  const runs = await done
  assert.equal(runs.find((r) => r.source.kind === 'worktree')?.verdict, 'piorou')
})

test('lote respeita o limite de concorrência da fila', async () => {
  let live = 0
  let peak = 0
  const slow: Runner = async (i, t, r) => {
    peak = Math.max(peak, ++live)
    await new Promise((res) => setTimeout(res, 15))
    live--
    return fakeScript(i, t, r)
  }
  const { lab } = makeLab({ runners: { script: slow, mastra: slow } })
  const { runIds, done } = await lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'main' }, input, batch: { scenarios: ['avancado-4x', 'iniciante-3x'], semanas: [1, 2, 3], compareWithMain: false } })
  assert.equal(runIds.length, 6)
  await done
  assert.equal(peak, 2)
})

test('entrada inválida e run interrompido', async () => {
  const { store, lab } = makeLab()
  await assert.rejects(lab.generate({ target: { kind: 'script', id: 'x' }, source: { kind: 'main' }, input }), /não existe nesta versão/)
  await assert.rejects(lab.generate({ target: { kind: 'script', id: 'nxt-lift-advanced-script' }, source: { kind: 'main' }, input: { ...input, semana: 9 } }), /o ciclo do avançado tem 6 semanas \(pedido: S9\)/)
  const base = { target: { kind: 'script' as const, id: 's' }, source: { kind: 'main' as const }, input: input as RunInput, markdown: '', json: null, seed: 1, durationMs: 0, shas: {}, product: 'weight-training' as const }
  await store.saveRun({ ...base, id: 'run-old', status: 'running', createdAt: '2026-01-01T00:00:00Z' })
  assert.equal(await lab.recoverInterrupted(), 1)
  assert.equal((await store.getRun('run-old'))?.status, 'failed')
})

test('preset do specs/anamnese.json vira respostas concretas', () => {
  assert.deepEqual(specToAnswers({ skillLevel: 'beginner|intermediate|advanced', strengthFrequency: 'none|sporadic|regular (informativo)', weeklyDays: 6, jointLimitation: ['other', 'spine'] }), {
    skillLevel: 'beginner',
    strengthFrequency: 'none',
    weeklyDays: '6',
    jointLimitation: ['other', 'spine'],
  })
})

test('rotas: POST /api/lab/runs com erro 4xx legível e GET /api/runs filtra por product e pairId', async () => {
  const dataDir = dir()
  const app = new Hono()
  await register(app, { roots: main, dataDir, cfg: {}, procs: { list: async () => [] } } as unknown as AppContext)
  const bad = await app.request('/api/lab/runs', { method: 'POST', body: JSON.stringify({ target: { kind: 'x' } }), headers: { 'content-type': 'application/json' } })
  assert.equal(bad.status, 400)
  assert.match((await bad.json()).error, /target/)
  assert.equal((await app.request('/api/runs/nao-existe')).status, 404)

  const store = new LabStore(dataDir)
  const base = { status: 'ok' as const, target: { kind: 'script' as const, id: 's' }, input: input as RunInput, markdown: '# A', json: null, seed: 1, durationMs: 1, shas: {}, createdAt: '2026-10-30T00:00:00Z' }
  await store.saveRun({ ...base, id: 'run-a', product: 'weight-training', pairId: 'pair-1', source: { kind: 'main' } })
  await store.saveRun({ ...base, id: 'run-b', product: 'weight-training', pairId: 'pair-1', source: { kind: 'worktree', workId: 'w-014' }, verdict: 'igual' })
  await store.saveRun({ ...base, id: 'run-c', product: 'running', source: { kind: 'main' } })
  const ids = async (q: string) => ((await (await app.request(`/api/runs${q}`)).json()) as { id: string }[]).map((r) => r.id).sort()
  assert.deepEqual(await ids('?product=weight-training&pairId=pair-1'), ['run-a', 'run-b'])
  assert.deepEqual(await ids('?product=running'), ['run-c'])
  const one = await (await app.request('/api/runs/run-b')).json()
  assert.equal(one.verdict, 'igual')
  assert.equal(one.markdown, '# A')
  const list = (await (await app.request('/api/runs?pairId=pair-1')).json()) as { markdown?: string; title: string }[]
  assert.equal(list[0].markdown, undefined)
  assert.equal(list[0].title, 'A')
})
