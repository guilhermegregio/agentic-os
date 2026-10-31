import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import type { SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import type { Roots } from '@agentic-os/nxt-domain'
import { mount as mountWorks } from '../works/routes.js'
import { WorksService } from '../works/service.js'
import { WorkStore } from '../works/store.js'
import { QualityActions, verifyResult, type ProcsLike } from './actions.js'
import { feedbackLines, normalizeFeedback, operatorMessage, toEvalViewer } from './feedback.js'
import { checkFormat, checkZod, type ZodDesc } from './format.js'
import { gradeMarkdown, type Exec } from './grader.js'
import { mount } from './routes.js'
import { graderInputs, skillOf, stripAddons } from './skills.js'
import { QualityStore } from './store.js'
import { readSuite } from './suites.js'
import type { QualityJob, RunLite } from './types.js'
import type { FeatureGet } from './validation.js'

const tmp = mkdtempSync(join(tmpdir(), 'quality-'))
after(() => rmSync(tmp, { recursive: true, force: true }))
let n = 0
const dir = () => {
  const d = join(tmp, `d${++n}`)
  mkdirSync(d, { recursive: true })
  return d
}

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FIXTURES = resolve(HERE, '../../web/src/features/run/fixtures')
const advancedMd = readFileSync(join(FIXTURES, 'advanced-w1.md'), 'utf8')
const advancedJson = JSON.parse(readFileSync(join(FIXTURES, 'advanced-w1.json'), 'utf8')) as unknown

// --- raízes falsas: main e o worktree do trabalho w-1 (agents + mastra) --------------

function fakeAgents(root: string, skills: string[]) {
  for (const s of skills) {
    mkdirSync(join(root, 'skills', s, 'scripts'), { recursive: true })
    writeFileSync(join(root, 'skills', s, 'scripts', 'grade_runs.py'), '# fake')
    for (const [k, pr, failing] of [
      ['base', 0.8, ['caso-a']],
      ['last', 0.9, ['caso-b']],
    ] as const) {
      mkdirSync(join(root, 'evaluations', s, k, 'eval-1'), { recursive: true })
      const runs = [
        { eval_id: 1, eval_name: failing[0], configuration: 'with_skill', result: { pass_rate: 0.8 } },
        { eval_id: 2, eval_name: 'eval-2', configuration: 'with_skill', result: { pass_rate: 1 } },
      ]
      writeFileSync(join(root, 'evaluations', s, k, 'benchmark.json'), JSON.stringify({ runs, run_summary: { with_skill: { pass_rate: { mean: pr } } } }))
    }
  }
}

function fakeMastra(root: string) {
  for (const [name, verify] of [
    ['nxt-lift-advanced-script', true],
    ['nxt-lift-warmup-script', false],
  ] as const) {
    mkdirSync(join(root, 'packages', name), { recursive: true })
    writeFileSync(join(root, 'packages', name, 'package.json'), JSON.stringify({ scripts: verify ? { verify: 'tsx scripts/verify.ts' } : {} }))
  }
}

const mainRoot = dir()
const wtRoot = dir()
const main: Roots = { app: join(mainRoot, 'app'), mastra: join(mainRoot, 'vps'), agents: join(mainRoot, 'agents') }
const wt = { agents: join(wtRoot, 'agents'), mastra: join(wtRoot, 'vps') }
fakeAgents(main.agents, ['nxt-lift-avancado-lesao', 'nxt-lift-iniciante'])
fakeAgents(wt.agents, ['nxt-lift-avancado-lesao', 'nxt-lift-iniciante'])
fakeMastra(main.mastra)
fakeMastra(wt.mastra)

const baseRun: RunLite = {
  id: 'run-a1',
  status: 'ok',
  target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
  source: { kind: 'worktree', workId: 'w-1' },
  input: { product: 'weight-training', anamnese: { skillLevel: 'advanced', injury: 'active' }, semana: 1, seed: 77, includeWarmup: false, includeMobility: false },
  markdown: advancedMd.replace('- tempo 75 min por sessão', '- tempo 75 min por sessão\n- lesões: joelho'),
  json: advancedJson,
  seed: 77,
  shas: { mastra: 'abc1234' },
  workId: 'w-1',
  product: 'weight-training',
  createdAt: '2026-10-30T10:00:00.000Z',
}

/** Grader falso: lê o eval_metadata e escreve um grading.json como o grade_runs.py. */
const fakeGrader =
  (seen: { args?: string[]; cwd?: string; md?: string; meta?: unknown } = {}): Exec =>
  async (cmd, args, opts) => {
    if (cmd === 'git') return { code: 1, stdout: '', stderr: 'not a repo' }
    seen.args = args
    seen.cwd = opts.cwd
    const iter = args[1]
    seen.md = readFileSync(join(iter, 'eval-1', 'with_skill', 'outputs', 'treino.md'), 'utf8')
    seen.meta = JSON.parse(readFileSync(join(iter, 'eval-1', 'eval_metadata.json'), 'utf8'))
    const expectations = [
      { text: "Header é '# Semana 1 - Acumulação Base'", passed: true, evidence: 'ok' },
      { text: 'Lesão de joelho respeitada', passed: false, evidence: 'Agachamento Livre no DIA B' },
    ]
    writeFileSync(join(iter, 'eval-1', 'with_skill', 'grading.json'), JSON.stringify({ expectations, summary: { pass_rate: 0.5 } }))
    return { code: 0, stdout: '', stderr: '' }
  }

/** Procs falso: grava o que foi pedido e termina na hora com o código configurado. */
function fakeProcs(exit = 0, log: string[] = ['ok']) {
  const started: Parameters<ProcsLike['start']>[0][] = []
  const procs: ProcsLike = {
    start: async (i) => {
      started.push(i)
      return { id: `proc-${started.length}` }
    },
    get: async () => ({ status: 'exited', exitCode: exit, log }),
  }
  return { procs, started }
}

const workGet = (extra: Record<string, unknown> = {}): FeatureGet =>
  (async <T>(path: string) => {
    if (path === '/api/works/w-1') return { id: 'w-1', worktrees: [{ repo: 'agents', path: wt.agents }, { repo: 'mastra', path: wt.mastra }] } as T
    if (path === '/api/works/w-app') return { id: 'w-app', worktrees: [{ repo: 'app', path: '/x/app' }] } as T
    return (extra[path] as T) ?? null
  }) as FeatureGet

// --- skill do run e entrada do grader ----------------------------------------------

test('skill do run: pacote do script manda; Mastra usa nível + lesão da anamnese', () => {
  assert.deepEqual(skillOf(baseRun), { skill: 'nxt-lift-avancado-lesao' })
  assert.deepEqual(skillOf({ ...baseRun, target: { kind: 'script', id: 'nxt-lift-beginer-script' } }), { skill: 'nxt-lift-iniciante' })
  assert.deepEqual(skillOf({ ...baseRun, target: { kind: 'mastra', id: 'generate-microcycle-weight-training-free' }, input: { ...baseRun.input, anamnese: { skillLevel: 'beginner', injury: 'healed' } } }), {
    skill: 'nxt-lift-iniciante',
  })
  assert.deepEqual(skillOf({ ...baseRun, target: { kind: 'mastra', id: 'x' } }), { skill: 'nxt-lift-avancado-lesao' })
  const run = skillOf({ ...baseRun, input: { ...baseRun.input, product: 'running' } })
  assert.equal(run.skill, null)
})

test('entrada do grader sai do cabeçalho do treino; aquecimento e mobilidade saem do markdown', () => {
  assert.deepEqual(graderInputs(baseRun), { freq: 4, tempo: 75, semana: 1, lesoes: ['joelho'] })
  const wm = readFileSync(join(FIXTURES, 'advanced-wm-w1.md'), 'utf8')
  const stripped = stripAddons(wm)
  assert.ok(wm.includes('### Warmup') && wm.includes('### Mobility'))
  assert.ok(!stripped.includes('### Warmup') && !stripped.includes('### Mobility'))
  assert.equal((stripped.match(/^## DIA/gm) ?? []).length, (wm.match(/^## DIA/gm) ?? []).length)
  assert.ok(stripped.includes('### Exercícios'))
})

test('grader: iteração temporária no DATA_DIR com o layout do grade_runs.py, removida no fim', async () => {
  const dataDir = dir()
  const seen: Parameters<typeof fakeGrader>[0] = {}
  const g = await gradeMarkdown({ dataDir, agentsRoot: main.agents, skill: 'nxt-lift-avancado-lesao', runId: 'run-a1', markdown: '# Semana 1', inputs: { freq: 2 }, exec: fakeGrader(seen) })
  assert.equal(g.passRate, 0.5)
  assert.equal(g.expectations[1].evidence, 'Agachamento Livre no DIA B')
  assert.ok(seen.args![1].startsWith(join(dataDir, 'quality', 'grading')), 'iteração fica no DATA_DIR')
  assert.equal(seen.args![2], 'with_skill')
  assert.equal(seen.cwd, join(main.agents, 'skills', 'nxt-lift-avancado-lesao'))
  assert.deepEqual((seen.meta as { inputs: unknown }).inputs, { freq: 2 })
  assert.ok(!existsSync(seen.args![1]), 'iteração temporária apagada')
})

const realAgents = join(homedir(), 'code', 'nxt-training-agents')
test('grader real (nxt-training-agents da máquina): expectations com evidência, sem escrever no repo', { skip: !existsSync(join(realAgents, 'skills/nxt-lift-avancado/scripts/grade_runs.py')) }, async () => {
  const dataDir = dir()
  const g = await gradeMarkdown({ dataDir, agentsRoot: realAgents, skill: 'nxt-lift-avancado', runId: 'run-real', markdown: advancedMd, inputs: graderInputs({ ...baseRun, markdown: advancedMd }) })
  assert.ok(g.expectations.length > 10)
  assert.ok(g.expectations.every((e) => typeof e.passed === 'boolean' && typeof e.evidence === 'string'))
  assert.equal(g.passRate, 1)
})

// --- formato dos cards ---------------------------------------------------------------

const S = (extra: Partial<ZodDesc> = {}): ZodDesc => ({ type: 'string', ...extra })
const WorkoutSchema: ZodDesc = {
  type: 'object',
  shape: {
    name: S({ min: 1 }),
    sessionDay: { type: 'number', int: true, min: 1, max: 7 },
    exercises: { type: 'array', min: 1, element: { type: 'object', shape: { id: S(), name: S({ min: 1 }), type: { type: 'enum', values: ['tradicional', 'superset'] }, blockId: S({ optional: true }) } } },
  },
}

test('formato: schema do Mastra + o que os cards exigem, com o caminho do problema', () => {
  assert.equal(checkFormat(advancedJson, null, { mastraSchema: false }).ok, true)
  const bad = { workouts: [{ name: 'A', sessionDay: 9, exercises: [{ id: 'ex-1', name: '', type: 'circuito' }] }, { name: 'B', sessionDay: 2, exercises: [] }] }
  const r = checkFormat(bad, { WorkoutSchema }, { mastraSchema: true })
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => p.startsWith('json.workouts[0].sessionDay')))
  assert.ok(r.problems.some((p) => p.includes('json.workouts[0].exercises[0].type')))
  assert.ok(r.problems.some((p) => p.includes('json.workouts[1].exercises: esperado ao menos 1')))
  assert.ok(r.checked.startsWith('WorkoutSchema'))
  const out: string[] = []
  checkZod(WorkoutSchema, { name: 'x', sessionDay: 1 }, 'w', out)
  assert.deepEqual(out, ['w.exercises: obrigatório'])
  assert.equal(checkFormat('texto', null, { mastraSchema: true, snapshotError: 'tsx falhou' }).checked.includes('tsx falhou'), true)
})

// --- feedback --------------------------------------------------------------------------

test('feedback: nota 1–5, por run/dia/exercício; vazio é descartado; exporta feedback.json do eval-viewer', () => {
  assert.throws(() => normalizeFeedback('run-a1', { run: { score: 7, comment: '' } }, null), /1–5/)
  assert.throws(() => normalizeFeedback('run-a1', { runId: 'outro' }, null), /outro/)
  const fb = normalizeFeedback(
    'run-a1',
    { run: { score: 4, comment: ' bom ' }, days: { 2: { score: 2, comment: 'joelho' }, 3: { score: 0, comment: '' } }, exercises: { 'ex-1': { score: 1, comment: 'troca' } } },
    { runId: 'run-a1', run: { score: 0, comment: '' }, days: {}, exercises: {}, sentToAgentAt: 'antes', sentToWork: 'w-1' },
  )
  assert.deepEqual(Object.keys(fb.days), ['2'])
  assert.equal(fb.run.comment, 'bom')
  assert.equal(fb.sentToAgentAt, 'antes')
  const lines = feedbackLines(baseRun, fb)
  assert.equal(lines.length, 3)
  assert.match(lines[2], /ex-1, dia 1/)
  const ev = toEvalViewer(baseRun, fb)
  assert.equal(ev.status, 'complete')
  assert.equal(ev.reviews[0].run_id, 'eval-1-with_skill')
  assert.match(ev.reviews[0].feedback, /joelho/)
})

// --- rotas: validação, feedback → operador, rerun ------------------------------------

function appWith(opts: { exec?: Exec; run?: RunLite } = {}) {
  const dataDir = dir()
  const app = new Hono()
  const sent: { workId: string; text: string }[] = []
  const labPosts: unknown[] = []
  const runs = new Map<string, RunLite>([[baseRun.id, opts.run ?? baseRun]])
  app.get('/api/runs/:id', (c) => {
    const r = runs.get(c.req.param('id'))
    return r ? c.json(r) : c.json({ error: 'não' }, 404)
  })
  app.get('/api/works/:id', (c) =>
    c.req.param('id') === 'w-1' ? c.json({ id: 'w-1', worktrees: [{ repo: 'agents', path: wt.agents }, { repo: 'mastra', path: wt.mastra }] }) : c.json({ error: 'não' }, 404),
  )
  app.post('/api/works/:id/session/messages', async (c) => {
    if (c.req.param('id') !== 'w-1') return c.json({ error: 'trabalho não encontrado' }, 404)
    sent.push({ workId: c.req.param('id'), text: ((await c.req.json()) as { text: string }).text })
    return c.json({ ok: true, sessionId: 's-1' })
  })
  app.post('/api/lab/runs', async (c) => {
    const b = (await c.req.json()) as { input: RunLite['input'] }
    labPosts.push(b)
    const id = `run-r${labPosts.length}`
    runs.set(id, { ...baseRun, id, seed: b.input.seed })
    return c.json({ runIds: [id] })
  })
  const get: FeatureGet = async <T>(path: string) => {
    const r = await app.request(path)
    return r.ok ? ((await r.json()) as T) : null
  }
  const post = async <T>(path: string, body: unknown) => {
    const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, body: (await r.json()) as T }
  }
  const store = new QualityStore(dataDir)
  const { procs, started } = fakeProcs()
  const actions = new QualityActions({ store, procs, dataDir, main, get, pollMs: 5 })
  mount(app, { store, dataDir, main, get, post, actions, schemas: async () => ({ WorkoutSchema }), exec: opts.exec ?? fakeGrader() })
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await app.request(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, any> }
  }
  return { app, call, sent, labPosts, started, dataDir, store }
}

test('validação do run de nxt-lift-avancado-lesao: verificações do grader (passou/falhou + evidência) e o formato dos cards', async () => {
  const seen: Parameters<typeof fakeGrader>[0] = {}
  const { call } = appWith({ exec: fakeGrader(seen) })
  const r = await call('GET', '/api/runs/run-a1/validation')
  assert.equal(r.status, 200)
  assert.equal(r.json.skill, 'nxt-lift-avancado-lesao')
  assert.equal(seen.cwd, join(wt.agents, 'skills', 'nxt-lift-avancado-lesao'), 'grader do worktree do trabalho')
  const grader = r.json.expectations.filter((e: { source: string }) => e.source === 'grader')
  assert.equal(grader.length, 2)
  assert.deepEqual(
    grader.map((e: { passed: boolean }) => e.passed),
    [true, false],
  )
  assert.equal(grader[1].evidence, 'Agachamento Livre no DIA B')
  const fmt = r.json.expectations.find((e: { source: string }) => e.source === 'format')
  assert.equal(fmt.text, 'Resultado segue o formato dos cards do app')
  assert.equal(fmt.passed, true)
  assert.equal(r.json.passRate, 0.667)
  // cache: o GET seguinte não roda o grader de novo
  seen.args = undefined
  await call('GET', '/api/runs/run-a1/validation')
  assert.equal(seen.args, undefined)
  // revalidar roda
  await call('POST', '/api/runs/run-a1/validation')
  assert.ok(seen.args)
})

test('validação: run sem grader de skill ainda checa o formato; run inexistente é 404', async () => {
  const { call } = appWith({ run: { ...baseRun, input: { ...baseRun.input, product: 'running' } } })
  const r = await call('GET', '/api/runs/run-a1/validation')
  assert.equal(r.json.skill, null)
  assert.match(r.json.graderNote, /sem grader de skill/)
  assert.equal(r.json.expectations.length, 1)
  assert.equal((await call('GET', '/api/runs/nao-existe/validation')).status, 404)
})

test('feedback salvo junto do run e enviado ao operador do trabalho com o run e as verificações', async () => {
  const { call, sent } = appWith()
  assert.equal((await call('POST', '/api/runs/run-a1/feedback/send', {})).status, 409, 'sem feedback salvo não envia')
  const saved = await call('POST', '/api/runs/run-a1/feedback', { runId: 'run-a1', run: { score: 3, comment: 'Volume alto' }, days: { 2: { score: 2, comment: 'Dia B pesado demais pro joelho' } }, exercises: {} })
  assert.equal(saved.status, 200)
  assert.equal((await call('GET', '/api/runs/run-a1/feedback')).json.days['2'].comment, 'Dia B pesado demais pro joelho')
  const r = await call('POST', '/api/runs/run-a1/feedback/send', {})
  assert.equal(r.status, 200)
  assert.equal(r.json.workId, 'w-1')
  assert.equal(sent.length, 1)
  const text = sent[0].text
  assert.match(text, /run-a1/)
  assert.match(text, /nxt-lift-advanced-lesao-script/)
  assert.match(text, /seed 77/)
  assert.match(text, /✕ Lesão de joelho respeitada — Agachamento Livre no DIA B/)
  assert.match(text, /Volume alto/)
  assert.match(text, /Dia B pesado demais pro joelho/)
  assert.match(text, /\(sessionDay=2\)/, 'markdown do dia comentado vai junto')
  assert.ok(!text.includes('(sessionDay=1)'), 'só os dias comentados')
  assert.ok((await call('GET', '/api/runs/run-a1/feedback')).json.sentToAgentAt)
  const exp = await call('GET', '/api/runs/run-a1/feedback/export')
  assert.equal(exp.json.reviews[0].run_id, 'eval-1-with_skill')
})

test('run da main não tem trabalho: enviar ao agent recusa com o motivo', async () => {
  const { call, sent } = appWith({ run: { ...baseRun, source: { kind: 'main' }, workId: undefined } })
  await call('POST', '/api/runs/run-a1/feedback', { run: { score: 2, comment: 'x' } })
  const r = await call('POST', '/api/runs/run-a1/feedback/send', {})
  assert.equal(r.status, 409)
  assert.match(r.json.error, /no ar/)
  assert.equal(sent.length, 0)
})

test('rerun (mesma seed): novo run com a mesma entrada, seed, alvo e versão', async () => {
  const { call, labPosts } = appWith()
  const r = await call('POST', '/api/runs/run-a1/rerun')
  assert.equal(r.status, 200)
  assert.equal(r.json.previousId, 'run-a1')
  assert.notEqual(r.json.runId, 'run-a1')
  const req = labPosts[0] as { target: unknown; source: unknown; input: RunLite['input'] }
  assert.deepEqual(req.target, baseRun.target)
  assert.deepEqual(req.source, baseRun.source)
  assert.deepEqual(req.input, { ...baseRun.input, seed: 77 })
  const fresh = await call('GET', `/api/runs/${r.json.runId}`)
  assert.equal(fresh.json.seed, 77, 'comparável com o anterior pela mesma seed')
})

// --- botões da Qualidade ---------------------------------------------------------------

test('promover sem confirmação é impossível: nada é iniciado', async () => {
  const { call, started } = appWith()
  for (const body of [{ skill: 'nxt-lift-iniciante', workId: 'w-1' }, { skill: 'nxt-lift-iniciante', workId: 'w-1', confirm: 'sim' }, { skill: 'nxt-lift-iniciante', workId: 'w-1', confirm: 'nxt-lift-avancado' }]) {
    const r = await call('POST', '/api/quality/promote', body)
    assert.equal(r.status, 409)
    assert.match(r.json.error, /confirmação explícita/)
  }
  assert.equal(started.length, 0)
  const onMain = await call('POST', '/api/quality/promote', { skill: 'nxt-lift-iniciante', confirm: 'nxt-lift-iniciante' })
  assert.equal(onMain.status, 409, 'na main nem com confirmação')
  assert.equal(started.length, 0)
  const ok = await call('POST', '/api/quality/promote', { skill: 'nxt-lift-iniciante', workId: 'w-1', confirm: 'nxt-lift-iniciante' })
  assert.equal(ok.status, 202)
  assert.equal(started.length, 1)
  assert.equal(started[0].cwd, wt.agents)
  assert.match(started[0].cmd, /scripts\/eval-promote\.sh 'nxt-lift-iniciante' last$/)
})

test('snapshot só no worktree; review na main gera no DATA_DIR', async () => {
  const { call, started, dataDir } = appWith()
  assert.equal((await call('POST', '/api/quality/snapshot', { skill: 'nxt-lift-iniciante' })).status, 409)
  assert.equal(started.length, 0)
  mkdirSync(join(main.agents, '.claude/skills/skill-creator/eval-viewer'), { recursive: true })
  writeFileSync(join(main.agents, '.claude/skills/skill-creator/eval-viewer/generate_review.py'), '')
  const r = await call('POST', '/api/quality/review', { skill: 'nxt-lift-iniciante' })
  assert.equal(r.status, 202)
  assert.match(started[0].cmd, new RegExp(`--static '${join(dataDir, 'quality', 'reviews')}`))
  const w = await call('POST', '/api/quality/review', { skill: 'nxt-lift-iniciante', workId: 'w-1' })
  assert.equal(w.status, 202)
  assert.equal(started[1].cwd, wt.agents)
  assert.match(started[1].cmd, /scripts\/eval-review\.sh/)
})

test('rodar eval: no trabalho roda no worktree; na main corrige uma cópia no DATA_DIR; o resultado volta no job', async () => {
  const { call, started, dataDir } = appWith()
  const w = await call('POST', '/api/quality/eval', { skill: 'nxt-lift-avancado-lesao', workId: 'w-1' })
  assert.equal(w.status, 202)
  assert.equal(started[0].cwd, join(wt.agents, 'skills', 'nxt-lift-avancado-lesao'))
  assert.ok(started[0].cmd.includes(`'${join(wt.agents, 'evaluations', 'nxt-lift-avancado-lesao', 'iteration-1')}' with_skill`))
  // o grader falso não roda: a iteração criada tem o benchmark do last (0.9)
  const job = await call('GET', `/api/quality/jobs/${w.json.jobId}`)
  assert.equal(job.json.status, 'ok')
  assert.equal(job.json.passRate, 0.9)
  const m = await call('POST', '/api/quality/eval', { skill: 'nxt-lift-avancado-lesao' })
  assert.ok(started[1].cmd.includes(join(dataDir, 'quality', 'evals')), 'main: só cópia no DATA_DIR')
  assert.ok(!existsSync(join(main.agents, 'evaluations', 'nxt-lift-avancado-lesao', 'iteration-1')), 'main intocada')
  assert.equal(m.status, 202)
  const q = await call('GET', '/api/quality?workId=w-1')
  const suite = q.json.suites.find((s: { skill: string }) => s.skill === 'nxt-lift-avancado-lesao')
  assert.equal(suite.last.source, 'worktree')
  assert.ok(suite.trend.some((p: { label: string }) => p.label === 'eval w-1'), 'eval rodado entra na tendência')
  assert.equal((await call('POST', '/api/quality/eval', { skill: 'nao-existe', workId: 'w-1' })).status, 404)
})

test('Qualidade: base, last, variação, tendência e casos falhando por skill; verify com resultado ou motivo', async () => {
  const { call } = appWith()
  const q = await call('GET', '/api/quality')
  assert.equal(q.status, 200)
  assert.equal(q.json.source.kind, 'main')
  const s = q.json.suites.find((x: { skill: string }) => x.skill === 'nxt-lift-iniciante')
  assert.equal(s.base.passRate, 0.8)
  assert.equal(s.last.passRate, 0.9)
  assert.equal(s.delta, 0.1)
  assert.deepEqual(s.failing, ['caso-b'])
  assert.equal(s.evals, 2)
  assert.ok(s.trend.length >= 1)
  const v = Object.fromEntries(q.json.verify.map((x: { script: string }) => [x.script, x]))
  assert.equal(v['nxt-lift-advanced-script'].status, 'never')
  assert.match(v['nxt-lift-advanced-script'].note, /nunca rodou/)
  assert.match(v['nxt-lift-warmup-script'].note, /sem script "verify"/)
  assert.equal((await call('POST', '/api/quality/verify', { script: 'nxt-lift-warmup-script' })).status, 422)
  const run = await call('POST', '/api/quality/verify', { script: 'nxt-lift-advanced-script' })
  assert.equal(run.status, 202)
  await call('GET', `/api/quality/jobs/${run.json.jobId}`)
  const after = await call('GET', '/api/quality')
  const adv = after.json.verify.find((x: { script: string }) => x.script === 'nxt-lift-advanced-script')
  assert.equal(adv.status, 'pass')
  assert.ok(adv.at)
})

test('verify: resultado pelo log (X/Y do grader, falha, erro com o motivo)', () => {
  const job: QualityJob = { id: 'j', action: 'verify', subject: 'nxt-lift-beginer-script', source: 'main', cwd: '/', cmd: '', procId: 'p', status: 'failed', exitCode: 2, startedAt: '2026-10-30T10:00:00Z', endedAt: '2026-10-30T10:00:02Z' }
  const err = verifyResult(job, ['$ tsx scripts/verify.ts', 'grader falhou:', " python3: can't open file '/x/grade_runs.py': [Errno 2]", '[ELIFECYCLE] Command failed with exit code 2.'])
  assert.equal(err.status, 'error')
  assert.match(err.note!, /can't open file '\/x\/grade_runs\.py'/)
  assert.equal(err.durationMs, 2000)
  const fail = verifyResult({ ...job, exitCode: 1 }, ['=== Grader: 70/72 runs com 29/29 ===', '❌ FALHAS PRESENTES'])
  assert.deepEqual([fail.status, fail.passed, fail.total], ['fail', 70, 72])
  const pass = verifyResult({ ...job, status: 'ok', exitCode: 0 }, ['=== Grader: 72/72 runs com 29/29 ===', '✅ TUDO VERDE'])
  assert.deepEqual([pass.status, pass.passed, pass.total, pass.note], ['pass', 72, 72, '✅ TUDO VERDE'])
})

test('eval de trabalho sem worktree do nxt-training-agents é recusado', async () => {
  const store = new QualityStore(dir())
  const { procs, started } = fakeProcs()
  const actions = new QualityActions({ store, procs, dataDir: dir(), main, get: workGet() })
  await assert.rejects(actions.start({ action: 'eval', subject: 'nxt-lift-iniciante', workId: 'w-app' }), /não tem worktree do nxt-training-agents/)
  assert.equal(started.length, 0)
})

test('suite lida sem git (repo falso): trend cai para base e last', async () => {
  const s = await readSuite({ agentsRoot: main.agents, skill: 'nxt-lift-iniciante', source: 'main', history: [], exec: fakeGrader() })
  assert.deepEqual(
    s.trend.map((p) => p.label),
    ['base', 'last'],
  )
  assert.deepEqual(s.problems, [])
})

test('mensagem ao operador corta markdown grande e diz onde está o registro completo', () => {
  const fb = normalizeFeedback('run-a1', { run: { score: 3, comment: 'ok' } }, null)
  const msg = operatorMessage({ run: baseRun, validation: null, feedback: fb, dataDir: '/data', maxMarkdown: 50 })
  assert.match(msg, /cortado/)
  assert.match(msg, /\/data\/runs\/run-a1\.json/)
  assert.match(msg, /validação ainda não rodou/)
})

test('benchmark resumido (pass_rate no topo): pass-rate do topo, casos falhando dos grading.json', async () => {
  const root = dir()
  const last = join(root, 'evaluations', 'nxt-lift-warmup', 'last')
  for (const [k, passed] of [
    ['eval-1', [true, true]],
    ['eval-2', [true, false]],
  ] as const) {
    mkdirSync(join(last, k, 'with_skill'), { recursive: true })
    writeFileSync(join(last, k, 'with_skill', 'grading.json'), JSON.stringify({ expectations: passed.map((p) => ({ text: 't', passed: p })) }))
  }
  writeFileSync(join(last, 'benchmark.json'), JSON.stringify({ iteration: 'iteration-3', evals_total: 2, pass_rate: 0.75 }))
  const s = await readSuite({ agentsRoot: root, skill: 'nxt-lift-warmup', source: 'main', history: [], exec: fakeGrader() })
  assert.equal(s.last?.passRate, 0.75)
  assert.equal(s.evals, 2)
  assert.deepEqual(s.failing, ['eval-2'])
})

// --- integração com a feature Trabalhos real (sessões do operador falsas) -------------

function fakeOperatorSessions() {
  const events = new Map<string, UiEvent[]>()
  const live = new Map<string, unknown>()
  let n = 0
  const mgr = {
    create(o: { prompt?: string; cwd: string }) {
      const id = `s${++n}`
      const ev: UiEvent[] = o.prompt ? [{ kind: 'user_text', text: o.prompt, seq: 1, ts: Date.now() }] : []
      events.set(id, ev)
      const s = {
        id,
        cwd: o.cwd,
        state: 'idle',
        model: 'fake',
        lastSeq: ev.length,
        send: async (text: string) => void ev.push({ kind: 'user_text', text, seq: ev.length + 1, ts: Date.now() }),
        subscribe: () => () => {},
        pendingPermissions: () => [],
        resolvePermission: () => false,
        interrupt: async () => {},
      }
      live.set(id, s)
      return s
    },
    get: (id: string) => live.get(id),
    stored: () => undefined,
    revive: () => undefined,
    close: () => {},
  }
  return { mgr: mgr as unknown as SessionManager, events }
}

test('enviar ao agent: a conversa do trabalho (feature works real) recebe o run, as verificações e o feedback', async () => {
  const dataDir = dir()
  const sessions = fakeOperatorSessions()
  const store = new WorkStore(dataDir)
  const svc = new WorksService({
    store,
    roots: main,
    kbVault: 'nxt',
    operatorName: 'Operador',
    operator: { sessions: sessions.mgr, dataDir, roots: main, apiBase: 'http://127.0.0.1:1', worktreesOf: () => [], knowledge: '# operador' },
    plans: async () => [],
    activity: async () => undefined,
    kbDev: async () => ({ ok: true, output: 'ok' }),
    readEvents: async (id) => sessions.events.get(id) ?? [],
    worktrees: { create: async () => ({}) as never, remove: async () => ({}) as never },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
  })
  const app = new Hono()
  mountWorks(app, svc)
  const { workId } = await svc.ask({ text: 'avançado com lesão de joelho: tirar agachamento livre' })
  const run: RunLite = { ...baseRun, source: { kind: 'worktree', workId }, workId }
  app.get('/api/runs/:id', (c) => (c.req.param('id') === run.id ? c.json(run) : c.json({ error: 'não' }, 404)))
  const get: FeatureGet = async <T>(path: string) => {
    const r = await app.request(path)
    return r.ok ? ((await r.json()) as T) : null
  }
  const post = async <T>(path: string, body: unknown) => {
    const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, body: (await r.json()) as T }
  }
  const qstore = new QualityStore(dataDir)
  mount(app, { store: qstore, dataDir, main, get, post, actions: new QualityActions({ store: qstore, procs: fakeProcs().procs, dataDir, main, get }), schemas: async () => ({ WorkoutSchema }), exec: fakeGrader() })
  const call = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await call(`/api/runs/${run.id}/feedback`, { exercises: { 'ex-1': { score: 2, comment: 'trocar por leg press' } } })).status, 200)
  const r = await call(`/api/runs/${run.id}/feedback/send`, {})
  assert.equal(r.status, 200)
  const detail = await svc.detail(workId)
  const last = detail.session.messages.at(-1)!
  assert.equal(last.role, 'user')
  assert.match(last.text, new RegExp(`Feedback do run ${run.id}`))
  assert.match(last.text, /Lesão de joelho respeitada/)
  assert.match(last.text, /trocar por leg press/)
})

test('job que termina sem código de saída: ok só se o artefato foi escrito depois do início', async () => {
  const dataDir = dir()
  const store = new QualityStore(dataDir)
  const procs: ProcsLike = { start: async () => ({ id: 'p1' }), get: async () => ({ status: 'exited', exitCode: null, log: ['Static viewer written to: x'] }) }
  const actions = new QualityActions({ store, procs, dataDir, main, get: workGet() })
  const out = join(dataDir, 'review.html')
  const base: QualityJob = { id: 'qjob-a', action: 'review', subject: 'nxt-lift-iniciante', source: 'main', cwd: '/', cmd: '', procId: 'p1', status: 'running', exitCode: null, startedAt: new Date().toISOString(), output: out }
  assert.equal((await actions.refresh({ ...base })).status, 'failed', 'sem artefato')
  writeFileSync(out, '<html>')
  assert.equal((await actions.refresh({ ...base, id: 'qjob-b' })).status, 'ok', 'artefato novo')
})
