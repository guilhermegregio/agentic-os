// Ciclo completo, semanas e restrições pela regra do gerador, validações de ciclo e custo.
// Runner de script falso e regras/plano falsos (test-kit): nada toca os repos NXT. O
// último teste roda o ciclo real do `nxt-lift-beginer-script` da main (pulável).
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import { defaultRoots, gitInfos, type Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { cycleChecks, fits } from './cycle-checks.js'
import { costOfTarget } from './cost.js'
import { Lab, type LabDeps } from './lab.js'
import { register } from './routes.js'
import { costOf, spanCost, traceCost } from './runners/mastra.js'
import { generateWithScript } from './runners/script.js'
import type { FeatureGet } from './sources.js'
import { LabStore, Queue } from './store.js'
import { FAKE_RULES, fakePlan, fakeRules, periodizedRunner } from './test-kit.js'
import type { AnamneseAnswers, GenerateRequest, RunRecord, TargetOption } from './types.js'

const tmp = mkdtempSync(join(tmpdir(), 'lab-cycle-'))
after(() => rmSync(tmp, { recursive: true, force: true }))
let n = 0
const dir = () => join(tmp, `d${++n}`)

const main: Roots = { app: '/main/app', mastra: '/main/vps', agents: '/main/agents' }
const wtVps = join(tmp, 'wt-vps')
mkdirSync(wtVps, { recursive: true })

const T = (kind: 'script' | 'mastra', id: string, product: TargetOption['product'] = 'weight-training', extra: Partial<TargetOption> = {}): TargetOption => ({ kind, id, label: id, group: 'g', addons: product === 'weight-training', product, ...extra })
const TARGETS = [
  T('script', 'nxt-lift-beginer-script'),
  T('script', 'nxt-lift-intermediate-script'),
  T('script', 'nxt-lift-advanced-script'),
  T('script', 'nxt-strength-runners-script', 'strength-runners'),
  T('script', 'nxt-run-script', 'running'),
  T('mastra', 'generate-microcycle-weight-training-free', 'weight-training', { free: true }),
  T('mastra', 'generate-microcycle-strength-runners-free', 'strength-runners', { free: true }),
]

const scenarios = [
  { id: 'ini-3x', label: 'Iniciante 3x', answers: { skillLevel: 'beginner', injury: 'none', sessionTime: '45-60', availableDays: ['mon', 'wed', 'fri'] }, flags: {} },
  { id: 'ini-2x', label: 'Iniciante 2x', answers: { skillLevel: 'beginner', injury: 'none', sessionTime: '45-60', availableDays: ['tue', 'thu'] }, flags: {} },
]
const get: FeatureGet = async <T>(path: string) => {
  if (path === '/api/works/w-021') return { id: 'w-021', worktrees: [{ repo: 'mastra', path: wtVps }] } as T
  if (path === '/api/products/weight-training') return { scenarios } as T
  return null
}

function makeLab(over: Partial<LabDeps> = {}) {
  const store = new LabStore(dir())
  const runner = periodizedRunner()
  const lab = new Lab({ store, queue: new Queue(2), main, dataDir: tmp, get, runners: { script: runner, mastra: runner }, listTargets: async () => TARGETS, rules: fakeRules, plan: fakePlan, today: () => '2026-10-31', preflight: async () => ({ ok: true, env: {} }), ...over })
  return { store, lab }
}

const lift = (level: string, extra: AnamneseAnswers = {}): GenerateRequest['input'] => ({
  product: 'weight-training',
  anamnese: { skillLevel: level, injury: 'none', sessionTime: '45-60', availableDays: ['mon', 'wed', 'fri'], ...extra },
  seed: 4242,
})
const script = (id: string) => ({ kind: 'script' as const, id })

test('semanas vindas da regra: intermediário S1…S5, iniciante e avançado até S6', async () => {
  const { lab } = makeLab()
  const described = await lab.describeTargets(TARGETS, main)
  const weeks = Object.fromEntries(described.map((t) => [t.id, t.weeks]))
  assert.equal(weeks['nxt-lift-intermediate-script'], 5)
  assert.equal(weeks['nxt-lift-beginer-script'], 6)
  assert.equal(weeks['nxt-lift-advanced-script'], 6)
  assert.deepEqual(weeks['nxt-strength-runners-script'], { min: 4, max: 12, default: 8 })
  assert.equal(weeks['nxt-run-script'], 'race')
  const byId = new Map(described.map((t) => [t.id, t]))
  assert.equal(byId.get('nxt-lift-intermediate-script')?.generatorId, 'nxt-lift-intermediario')
  assert.deepEqual(byId.get('nxt-strength-runners-script')?.constraints, { daysPerWeek: [2, 3], durations: [30, 45, 60, 90] })
  // Mastra de musculação: o gerador sai do nível × lesão da anamnese → sem generatorId nem semanas fixas
  const mw = byId.get('generate-microcycle-weight-training-free')!
  assert.equal(mw.generatorId, undefined)
  assert.equal(mw.weeks, undefined)
  // Mastra de força p/ corredores: gerador fixo do produto, mas generatorId só no script
  assert.deepEqual(byId.get('generate-microcycle-strength-runners-free')?.weeks, { min: 4, max: 12, default: 8 })

  for (const s of [1, 2, 3, 4, 5]) {
    const { done } = await lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'main' }, input: { ...lift('intermediate'), semana: s } })
    assert.equal((await done)[0].status, 'ok')
  }
  const { done } = await lab.generate({ target: script('nxt-lift-advanced-script'), source: { kind: 'main' }, input: { ...lift('advanced'), semana: 6 } })
  assert.equal((await done)[0].status, 'ok')
})

test('S6 do intermediário é recusada por qualquer caminho, antes de gravar run', async () => {
  const { store, lab } = makeLab()
  const msg = /o ciclo do intermediário tem 5 semanas \(pedido: S6\)/
  // run único
  await assert.rejects(lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'main' }, input: { ...lift('intermediate'), semana: 6 } }), msg)
  // lote de semanas
  await assert.rejects(lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'main' }, input: lift('intermediate'), batch: { scenarios: [], semanas: [4, 5, 6], compareWithMain: false } }), msg)
  // Mastra: o gerador sai da anamnese (intermediário) → mesma regra
  await assert.rejects(lab.generate({ target: { kind: 'mastra', id: 'generate-microcycle-weight-training-free' }, source: { kind: 'main' }, input: { ...lift('intermediate'), semana: 6 } }), msg)
  // no ar × trabalho: a regra de cada versão
  await assert.rejects(
    lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'worktree', workId: 'w-021' }, input: { ...lift('intermediate'), semana: 6 }, batch: { scenarios: [], semanas: [6], compareWithMain: true } }),
    /no ar: o ciclo do intermediário tem 5 semanas/,
  )
  assert.deepEqual(await store.listRuns(), [])
  // nada de ajuste silencioso no meio do caminho: a semana pedida é a gravada
  const { done } = await lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'main' }, input: { ...lift('intermediate'), semana: 5 } })
  assert.equal((await done)[0].input.semana, 5)
})

test('só valores permitidos: Força p/ Corredores com 4 dias e duração fora da regra são recusados', async () => {
  const { store, lab } = makeLab()
  const sr = (anamnese: AnamneseAnswers): GenerateRequest => ({ target: script('nxt-strength-runners-script'), source: { kind: 'main' }, input: { product: 'strength-runners', anamnese, seed: 1 } })
  await assert.rejects(lab.generate(sr({ weeklyDays: 4 })), /Força para Corredores aceita 2 ou 3 dias por semana \(pedido: 4\)/)
  await assert.rejects(lab.generate(sr({ weeklyDays: 3, planDuration: 14 })), /o ciclo de Força para Corredores tem de 4 a 12 semanas \(pedido: 14\)/)
  await assert.rejects(lab.generate({ ...sr({ weeklyDays: 3 }), input: { product: 'strength-runners', anamnese: { weeklyDays: 3 }, semana: 9 } }), /o ciclo de Força para Corredores tem 8 semanas \(pedido: S9; padrão do script\)/)
  // avançado não tem sessão de 60 min? tem; 45 não
  await assert.rejects(lab.generate({ target: script('nxt-lift-advanced-script'), source: { kind: 'main' }, input: lift('advanced', { sessionTime: '30-45' }) }), /Musculação — avançado aceita sessões de 60, 75 ou 90 min \(pedido: 45\)/)
  assert.deepEqual(await store.listRuns(), [])
  const ok = await lab.generate(sr({ weeklyDays: 3 }))
  assert.equal((await ok.done)[0].status, 'ok')
})

test('Corrida pela data da prova: N é o que o gerador calcula até a prova', async () => {
  const { lab, store } = makeLab()
  const req: GenerateRequest = { target: script('nxt-run-script'), source: { kind: 'main' }, input: { product: 'running', anamnese: { modo: 'prova', frequencia: '4' }, seed: 9 }, raceDate: '2026-12-26', batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true } }
  const { runIds, cycleId, done } = await lab.generate(req)
  await done
  assert.equal(runIds.length, 8) // 31/10 → 26/12: 8 semanas
  const cyc = (await store.getCycle(cycleId!))!
  assert.equal(cyc.input.anamnese.dataProva, '2026-12-26')
  assert.equal(cyc.input.today, '2026-10-31')
  assert.deepEqual(cyc.plan.map((w) => w.fase).slice(-3), ['pico', 'taper', 'prova'])
  await assert.rejects(lab.generate({ ...req, batch: undefined, input: { ...req.input, semana: 9 } }), /o ciclo da Corrida tem 8 semanas \(pedido: S9; data da prova\)/)
  await assert.rejects(lab.generate({ ...req, raceDate: undefined }), /modo prova precisa da data da prova/)
  await assert.rejects(lab.generate({ ...req, raceDate: '26/12/2026' }), /raceDate deve ser uma data AAAA-MM-DD/)
})

test('ciclo completo: N runs com a mesma seed e respostas, cycleId em cada run e DATA_DIR/cycles/<id>.json', async () => {
  const { store, lab } = makeLab()
  const { runIds, cycleId, done } = await lab.generate({ target: script('nxt-lift-intermediate-script'), source: { kind: 'main' }, input: lift('intermediate'), batch: { scenarios: [], semanas: [2], compareWithMain: false, cycle: true } })
  assert.ok(cycleId)
  assert.equal(runIds.length, 5)
  const runs = await done
  assert.deepEqual(runs.map((r) => r.input.semana), [1, 2, 3, 4, 5])
  assert.ok(runs.every((r) => r.seed === 4242 && r.cycleId === cycleId && JSON.stringify(r.input.anamnese) === JSON.stringify(runs[0].input.anamnese)))
  const file = JSON.parse(readFileSync(join(store.cyclesDir, `${cycleId}.json`), 'utf8'))
  assert.deepEqual(Object.keys(file).filter((k) => ['id', 'target', 'source', 'input', 'seed', 'runs'].includes(k)).sort(), ['id', 'input', 'runs', 'seed', 'source', 'target'])
  assert.deepEqual(file.runs, Object.fromEntries(runs.map((r) => [String(r.input.semana), r.id])))

  const view = await lab.cycleView(file)
  assert.equal(view.generator, 'nxt-lift-intermediario')
  assert.equal(view.seed, 4242)
  assert.deepEqual(view.weeks.map((w) => [w.semana, w.fase, w.deload, w.status]), [
    [1, 'Acumulação', false, 'ok'],
    [2, 'Intensificação', false, 'ok'],
    [3, 'Pico de Volume', false, 'ok'],
    [4, 'Overreaching Controlado', false, 'ok'],
    [5, 'Deload Estruturado', true, 'ok'],
  ])
  assert.equal(view.costUsd, 0) // script: soma dos custos reais (0)
  assert.deepEqual(view.mismatches, [])
  assert.deepEqual(view.slotTiers, { '1-0': 'S', '1-1': 'A', '1-2': 'B', '1-3': 'ISO' })
  assert.ok(view.checks.every((c) => c.passed), JSON.stringify(view.checks.filter((c) => !c.passed)))
  assert.ok(view.checks.some((c) => /deload reduz o volume/.test(c.text)))
})

test('deload só onde o produto tem: musculação destaca a S6; Força p/ Corredores não tem deload', async () => {
  const { store, lab } = makeLab()
  const ini = await lab.generate({ target: script('nxt-lift-beginer-script'), source: { kind: 'main' }, input: lift('beginner'), batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true } })
  await ini.done
  const v1 = await lab.cycleView((await store.getCycle(ini.cycleId!))!)
  assert.deepEqual(v1.weeks.filter((w) => w.deload).map((w) => w.semana), [6])
  const deload = v1.checks.find((c) => /deload reduz/.test(c.text))!
  assert.equal(deload.passed, true)
  assert.match(deload.evidence, /S5 136 → S6 96 \(-29%\)/)

  const sr = await lab.generate({ target: script('nxt-strength-runners-script'), source: { kind: 'main' }, input: { product: 'strength-runners', anamnese: { weeklyDays: 2 }, seed: 3 }, batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true } })
  await sr.done
  const v2 = await lab.cycleView((await store.getCycle(sr.cycleId!))!)
  assert.equal(v2.weeks.length, 8)
  assert.ok(v2.weeks.every((w) => !w.deload))
  assert.deepEqual([...new Set(v2.weeks.map((w) => w.fase))], ['BASE', 'INTENSIFICACAO', 'TRANSFORMACAO', 'POLIMENTO'])
  const none = v2.checks.find((c) => /Nenhuma semana aparece como deload/.test(c.text))!
  assert.equal(none.passed, true)
  assert.ok(!v2.checks.some((c) => /deload reduz/.test(c.text)))
  // se o gerador marcar deload num produto sem deload, a validação acusa
  const marked = cycleChecks(v2.weeks.map((w) => (w.semana === 3 ? { ...w, json: { ...(w.json as object), deload: true } } : w)), FAKE_RULES['nxt-strength-runners'])
  assert.deepEqual(marked.find((c) => /deload/.test(c.text))?.weeks, [3])
})

test('mismatches: a célula que foge da periodização vem com o valor e o que a regra pede', async () => {
  const { store, lab } = makeLab({ runners: { script: periodizedRunner({ breakWeek: 3 }), mastra: periodizedRunner() } })
  const { cycleId, done } = await lab.generate({ target: script('nxt-lift-beginer-script'), source: { kind: 'main' }, input: lift('beginner'), batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true } })
  await done
  const v = await lab.cycleView((await store.getCycle(cycleId!))!)
  assert.deepEqual(v.mismatches, [{ semana: 3, exercise: 'Elevação Lateral DB', field: 'sets', got: '9', want: '3' }])
  const sets = v.checks.find((c) => /^Séries/.test(c.text))!
  assert.equal(sets.passed, false)
  assert.deepEqual(sets.weeks, [3])
  assert.match(sets.evidence, /S3 Elevação Lateral DB: séries 9 \(pede 3\)/)
  assert.equal(v.checks.find((c) => /^Reps/.test(c.text))?.passed, true)
  assert.equal(v.checks.find((c) => /^RIR/.test(c.text))?.passed, true)
  // faixas da regra (RIR "1-2", "0-1")
  assert.ok(fits('1', '1-2') && fits('2', '1–2') && !fits('3', '1-2') && fits('8-10', '8–10') && !fits('', '3'))
})

test('ciclo no ar × trabalho: dois ciclos pareados, compare por semana com o que mudou', async () => {
  // o trabalho muda as séries do tier B na S4 (no ar segue a periodização)
  const runner = periodizedRunner()
  const workRunner: typeof runner = async (i, t, r, l) => {
    const out = await runner(i, t, r, l)
    if (r.mastra === wtVps && i.semana === 4) (out.json as { workouts: { exercises: { sets: string }[] }[] }).workouts[0].exercises[2].sets = '5'
    return { ...out, markdown: `${out.markdown}${r.mastra === wtVps && i.semana === 4 ? ' (trabalho)' : ''}` }
  }
  const { store, lab } = makeLab({ runners: { script: workRunner, mastra: workRunner } })
  const { runIds, cycleId, cycleIds, compareId, done } = await lab.generate({
    target: script('nxt-lift-beginer-script'),
    source: { kind: 'worktree', workId: 'w-021' },
    input: lift('beginner'),
    batch: { scenarios: [], semanas: [], compareWithMain: true, cycle: true },
  })
  await done
  assert.equal(runIds.length, 12)
  assert.ok(compareId)
  assert.deepEqual(cycleIds, [cycleId])
  const m = (await store.getCycle(cycleId!))!
  assert.equal(m.side, 'main')
  const w = (await store.getCycle(m.compareWith!))!
  assert.equal(w.workId, 'w-021')
  assert.equal(w.compareWith, m.id)
  const v = await lab.cycleView(m)
  assert.equal(v.compare?.workId, 'w-021')
  assert.equal(v.compare?.weeks.length, 6)
  assert.deepEqual(v.compare?.rows.map((r) => [r.semana, r.verdict]), [
    [1, 'igual'],
    [2, 'igual'],
    [3, 'igual'],
    [4, 'diferente'],
    [5, 'igual'],
    [6, 'igual'],
  ])
  assert.deepEqual(v.compare?.rows[3].changes, ['Elevação Lateral DB: séries 4 → 5'])
  // a comparação também sai por cenário e semana (pares do lote)
  const cmp = await lab.compareView((await store.getCompare(compareId!))!)
  assert.deepEqual(cmp.rows.map((r) => r.semana), [1, 2, 3, 4, 5, 6])
})

test('custo: script zero, Mastra pela faixa dos runs reais por semana, sem histórico = none', async () => {
  const { store, lab } = makeLab()
  const mastra = T('mastra', 'generate-microcycle-strength-runners-free', 'strength-runners')
  const fresh = await lab.describeTargets([T('script', 'nxt-lift-beginer-script'), mastra], main)
  assert.deepEqual(fresh.map((t) => t.cost), [{ kind: 'zero' }, { kind: 'none' }])
  const base = { status: 'ok' as const, source: { kind: 'main' as const }, input: { product: 'strength-runners' as const, anamnese: {}, semana: 1, seed: 1, includeWarmup: false, includeMobility: false, mobilityMinutes: 10 as const }, markdown: '', json: null, seed: 1, durationMs: 1, shas: {}, product: 'strength-runners' as const, createdAt: '2026-10-30T00:00:00Z' }
  const save = (id: string, extra: Partial<RunRecord>) => store.saveRun({ ...base, id, target: { kind: 'mastra', id: mastra.id }, ...extra })
  await save('run-m1', { costUsd: 0.012 })
  await save('run-m2', { costUsd: 0.02 })
  await save('run-m3', { costUsd: 0.05 })
  await save('run-m4', {}) // sem custo registrado: fora da faixa
  await save('run-m5', { status: 'failed', costUsd: 9 }) // falhou: fora
  const [, hist] = await lab.describeTargets([T('script', 'nxt-lift-beginer-script'), mastra], main)
  assert.deepEqual(hist.cost, { kind: 'history', min: 0.012, median: 0.02, max: 0.05, runs: 3 })
  assert.deepEqual(costOfTarget({ kind: 'script', id: 'x' }, await store.listRuns()), { kind: 'zero' })

  // custo real do Mastra: soma das chamadas de LLM do trace do run; chamada sem custo → ausente
  const spans = (costs: (number | undefined)[]) => [{ traceId: 't1', spanType: 'workflow_run' }, ...costs.map((c) => ({ traceId: 't1', spanType: 'model_generation', attributes: c === undefined ? { usage: { inputTokens: 10 } } : { providerMetadata: { openrouter: { usage: { cost: c } } } } }))]
  const fake = (costs: (number | undefined)[] | null) =>
    (async (url: string) => {
      if (!costs) return Response.json({ spans: [] })
      if (url.includes('/observability/traces?')) return Response.json({ spans: [{ traceId: 't1' }] })
      return Response.json({ traceId: 't1', spans: spans(costs) })
    }) as typeof fetch
  assert.deepEqual(await traceCost('http://m', 'r1', { fetch: fake([0.01, 0.0025]) }), { calls: 2, costUsd: 0.0125 })
  assert.deepEqual(await traceCost('http://m', 'r1', { fetch: fake([0.01, undefined]) }), { calls: 2 })
  assert.deepEqual(await traceCost('http://m', 'r1', { fetch: fake([]) }), { calls: 0, costUsd: 0 })
  assert.equal(await traceCost('http://m', 'r1', { fetch: fake(null), retries: 0 }), null)
  assert.equal(spanCost({ attributes: { costContext: { estimatedCost: 0.3 } } }), 0.3)
  const llm = T('mastra', 'treino-from-anamnese')
  assert.equal(costOf({}, llm, { costUsd: 0.0125 }), 0.0125)
  assert.equal(costOf({}, llm, { }), undefined) // há chamada sem custo: nunca estimar
  assert.equal(costOf({}, llm, null), undefined)
  assert.equal(costOf({}, { ...llm, free: true }, null), 0) // workflow -free roda só scripts
  assert.equal(costOf({ usage: { costUsd: 0.4 } }, llm, null), 0.4)
})

test('ciclo com run sem custo registrado: costUsd do ciclo fica ausente', async () => {
  const runner = periodizedRunner()
  const noCost: typeof runner = async (...a) => {
    const { costUsd: _c, ...rest } = await runner(...a)
    return rest
  }
  const { store, lab } = makeLab({ runners: { script: noCost, mastra: noCost } })
  const { cycleId, done } = await lab.generate({ target: { kind: 'mastra', id: 'generate-microcycle-weight-training-free' }, source: { kind: 'main' }, input: lift('intermediate'), batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true } })
  await done
  const v = await lab.cycleView((await store.getCycle(cycleId!))!)
  assert.equal(v.generator, 'nxt-lift-intermediario') // nível × lesão da anamnese
  assert.equal(v.weeks.length, 5)
  assert.equal('costUsd' in v, false)
})

test('rotas: /api/cycles lista e abre; run antigo sem cycleId abre normalmente', async () => {
  const dataDir = dir()
  const app = new Hono()
  await register(app, { roots: main, dataDir, cfg: {}, procs: { list: async () => [] } } as unknown as AppContext)
  const store = new LabStore(dataDir)
  const old: RunRecord = {
    id: 'run-antigo',
    status: 'ok',
    target: script('nxt-lift-beginer-script'),
    source: { kind: 'main' },
    input: { product: 'weight-training', anamnese: { skillLevel: 'beginner' }, semana: 1, seed: 1, includeWarmup: false, includeMobility: false, mobilityMinutes: 10 },
    markdown: '# Semana 1',
    json: { workouts: [] },
    seed: 1,
    durationMs: 1,
    shas: {},
    product: 'weight-training',
    createdAt: '2026-01-01T00:00:00Z',
  }
  await store.saveRun(old)
  const r = await app.request('/api/runs/run-antigo')
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.equal(body.cycleId, undefined)
  assert.equal(body.markdown, '# Semana 1')
  assert.deepEqual(await (await app.request('/api/runs?cycleId=cyc-x')).json(), [])
  assert.deepEqual(await (await app.request('/api/cycles')).json(), [])
  assert.equal((await app.request('/api/cycles/cyc-nao-existe')).status, 404)
  await store.saveCycle({ id: 'cyc-1', target: old.target, source: old.source, input: old.input, seed: 1, runs: { '1': 'run-antigo' }, product: 'weight-training', generatorId: 'nxt-lift-iniciante', plan: [{ semana: 1, phaseId: 'a', fase: 'A', deload: false }], title: 'Iniciante · S1–S1', createdAt: '2026-01-02T00:00:00Z' })
  const list = (await (await app.request('/api/cycles?product=weight-training')).json()) as { id: string; title: string; createdAt: string }[]
  assert.deepEqual(list.map((c) => [c.id, c.title, c.createdAt]), [['cyc-1', 'Iniciante · S1–S1', '2026-01-02T00:00:00Z']])
  const one = await app.request('/api/cycles/cyc-1')
  assert.equal(one.status, 200)
  assert.equal((await one.json()).weeks[0].runId, 'run-antigo')
})

// ---------------------------------------------------------------------------
// Real (pulável): ciclo do `nxt-lift-beginer-script` da main, regras e plano do próprio repo.

const codeDir = process.env.NXT_CODE_DIR ?? join(homedir(), 'code')
const realRoots = defaultRoots(codeDir)
const hasVps = existsSync(join(realRoots.mastra, 'packages/nxt-lift-beginer-script/src/generate.ts')) && existsSync(join(realRoots.mastra, 'apps/nxt-agents/node_modules/zod'))

test('real: ciclo do iniciante na main — 6 semanas, mesma seed, deload na S6, sem escrever nos repos', { skip: !hasVps && 'nxtapp-vps com deps não encontrado', timeout: 240_000 }, async () => {
  const before = await gitInfos(realRoots)
  const store = new LabStore(dir())
  const lab = new Lab({ store, queue: new Queue(2), main: realRoots, dataDir: tmp, get: async () => null, runners: { script: generateWithScript, mastra: generateWithScript } })
  const req: GenerateRequest = {
    target: script('nxt-lift-beginer-script'),
    source: { kind: 'main' },
    input: { product: 'weight-training', anamnese: { skillLevel: 'beginner', injury: 'none', jointLimitation: [], sessionTime: '45-60', weeklyDays: '3', availableDays: ['mon', 'wed', 'fri'] }, seed: 4242 },
    batch: { scenarios: [], semanas: [], compareWithMain: false, cycle: true },
  }
  await assert.rejects(lab.generate({ ...req, batch: undefined, input: { ...req.input, semana: 7 } }), /o ciclo do iniciante tem 6 semanas \(pedido: S7\)/)
  const { runIds, cycleId, done } = await lab.generate(req)
  const runs = await done
  assert.equal(runIds.length, 6)
  assert.ok(runs.every((r) => r.status === 'ok' && r.seed === 4242), runs.map((r) => r.error).join('; '))
  const v = await lab.cycleView((await store.getCycle(cycleId!))!)
  assert.deepEqual(v.weeks.map((w) => w.deload), [false, false, false, false, false, true])
  assert.ok(v.checks.find((c) => /Nenhuma semana está vazia/.test(c.text))?.passed)
  assert.ok(v.checks.find((c) => /deload reduz o volume/.test(c.text))?.passed, JSON.stringify(v.checks))
  // séries/reps/RIR e exercícios mantidos são o que o script real faz hoje (ele completa o
  // tempo com séries extras e troca exercícios entre semanas): a validação mostra, não esconde
  for (const re of [/^Séries/, /^Reps/, /^RIR/, /mesma seed/]) assert.ok(v.checks.some((c) => re.test(c.text)), String(re))
  assert.ok(v.mismatches.every((m) => !/s$/.test(m.got) || m.field !== 'reps'), 'isométrico fora da tabela')
  assert.ok(Object.keys(v.slotTiers).length > 0)
  const after = await gitInfos(realRoots)
  for (const k of ['app', 'mastra', 'agents'] as const) assert.deepEqual(after[k].dirty, before[k].dirty, `${k} mudou`)
})
