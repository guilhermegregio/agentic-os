// API de Regras com Hono `app.request` sobre as fixtures de regras do nxt-domain
// (script e skill do iniciante-lesão), copiadas para poder plantar o `rules.json`.
import assert from 'node:assert/strict'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { NO_SOURCE_NOTICE, rulesFromScript, type Roots } from '@agentic-os/nxt-domain'
import { tempDir, testApp, treeHash } from '../sync/test-kit.js'
import { register } from './routes.js'
import type { CatalogExercise, RulesView } from './types.js'

const RFX = fileURLToPath(new URL('../../../../packages/nxt-domain/src/rules/__fixtures__/', import.meta.url))
const DFX = fileURLToPath(new URL('../../../../packages/nxt-domain/src/__fixtures__/', import.meta.url))
const GEN = 'nxt-lift-iniciante-lesao'

const cleanups: (() => Promise<unknown>)[] = []
after(() => Promise.all(cleanups.map((f) => f())))

async function rulesRoots(): Promise<Roots> {
  const [agents, mastra] = await Promise.all([tempDir('agents'), tempDir('mastra')])
  cleanups.push(() => rm(agents, { recursive: true, force: true }), () => rm(mastra, { recursive: true, force: true }))
  await Promise.all([cp(join(RFX, 'agents'), agents, { recursive: true }), cp(join(RFX, 'mastra'), mastra, { recursive: true })])
  await mkdir(join(mastra, 'apps/nxt-agents/src/lib'), { recursive: true })
  await writeFile(
    join(mastra, 'apps/nxt-agents/src/lib/exercise-catalog.ts'),
    'export const EXERCISE_CATALOG = [\n  { "name_canonical": "Leg Press 45°", "name_en": "leg press 45", "name_slug": "leg-press-45", "video_url": "https://v/lp", "group": "QUAD" },\n  { "name_canonical": "Afundo BW", "name_slug": "afundo-bw", "video_url": "", "group": "QUAD" }\n];\n',
  )
  return { app: join(DFX, 'app'), mastra, agents }
}

test('regras sem fonte única: mostra o script com o aviso, os geradores do produto e a seção de lesões', async () => {
  const roots = await rulesRoots()
  const t = await testApp(register, [], roots)
  cleanups.push(t.cleanup)
  const { status, body } = await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}`)
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.product, 'weight-training')
  assert.equal(body.root, 'main')
  assert.deepEqual(body.generators.map((g) => g.id), ['nxt-lift-iniciante', GEN, 'nxt-lift-intermediario', 'nxt-lift-intermediario-lesao', 'nxt-lift-avancado', 'nxt-lift-avancado-lesao'])
  assert.deepEqual(body.generators.find((g) => g.id === GEN), { id: GEN, label: 'Musculação — iniciante com lesão', kind: 'lesao', origin: 'script', weeks: { kind: 'fixed', n: 3 } })

  const g = body.generator
  assert.equal(g.id, GEN)
  assert.equal(g.origin, 'script')
  assert.equal(g.notice, NO_SOURCE_NOTICE)
  assert.equal(g.sourceErrors, undefined)
  assert.ok(g.copies.includes('skill') && g.copies.includes('script') && g.copies.includes('lesao') && g.copies.includes('video'))
  assert.equal(g.periodization.length, 3)
  assert.deepEqual(g.periodization.map((w) => w.deload), [false, false, true])
  assert.ok(g.periodization.every((w) => w.seals.script?.state === 'ok'), 'sem fonte única o script é sempre ✓')
  assert.ok(Array.isArray(g.injuryRules))
  const lp = g.exercises.find((e) => e.name === 'Leg Press 45°')!
  assert.equal(lp.video, 'https://v/lp')
  assert.equal(lp.seals.video?.state, 'ok')
  assert.equal(g.exercises.find((e) => e.name === 'Afundo BW')!.video, null)
  assert.equal(typeof g.divergent, 'number')

  // sem generator: o primeiro gerador do produto
  const first = await t.json<RulesView>('/api/products/weight-training/rules')
  assert.equal(first.body.generator.id, 'nxt-lift-iniciante')
  assert.equal(first.body.generator.kind, 'base')
  assert.equal(first.body.generator.injuryRules, undefined)
})

test('fonte única plantada: a próxima leitura já é a fonte (cache por mtime) e a célula do script diverge', async () => {
  const roots = await rulesRoots()
  const t = await testApp(register, [], roots)
  cleanups.push(t.cleanup)
  assert.equal((await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}`)).body.generator.origin, 'script')

  const source = { ...(await rulesFromScript(roots, GEN)), origin: 'fonte-unica', unparsed: [] }
  source.periodization[1].byTier.B.sets = '5' // o script tem 3
  await writeFile(join(roots.agents, `skills/${GEN}/rules.json`), JSON.stringify(source))
  const { body } = await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}`)
  assert.equal(body.generator.origin, 'fonte-unica')
  assert.match(body.generator.notice, /fonte única/)
  assert.equal(body.generators.find((g) => g.id === GEN)!.origin, 'fonte-unica')
  const s2 = body.generator.periodization.find((w) => w.week === 2)!
  assert.deepEqual(s2.cellDiffs.filter((d) => d.text.startsWith('script')), [{ cell: 'B.sets', text: 'script: 3' }])
  assert.equal(s2.seals.script?.state, 'diff')

  // inválido: volta para o script, com os erros do zod
  await writeFile(join(roots.agents, `skills/${GEN}/rules.json`), JSON.stringify({ ...source, phases: 'nenhuma' }))
  const bad = await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}`)
  assert.equal(bad.body.generator.origin, 'script')
  assert.equal(bad.body.generator.notice, NO_SOURCE_NOTICE)
  assert.ok(bad.body.generator.sourceErrors!.some((e) => e.startsWith('phases')), JSON.stringify(bad.body.generator.sourceErrors))
})

test('regra nova só vale quando sobe: root=main lê a main; o worktree só com root=<workId>', async () => {
  const roots = await rulesRoots()
  const wt = await tempDir('wt-agents')
  cleanups.push(() => rm(wt, { recursive: true, force: true }))
  await cp(roots.agents, wt, { recursive: true })
  const source = { ...(await rulesFromScript(roots, GEN)), origin: 'fonte-unica', unparsed: [] }
  await writeFile(join(wt, `skills/${GEN}/rules.json`), JSON.stringify(source))
  const t = await testApp(register, [{ id: 'w-rules', title: 'regras', product: 'weight-training', step: 4, worktrees: [{ repo: 'agents', path: wt }] }], roots)
  cleanups.push(t.cleanup)
  const before = await treeHash(roots.agents)

  assert.equal((await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}&root=main`)).body.generator.origin, 'script')
  const w = await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}&root=w-rules`)
  assert.equal(w.body.root, 'w-rules')
  assert.equal(w.body.generator.origin, 'fonte-unica')
  assert.equal((await t.json<RulesView>(`/api/products/weight-training/rules?generator=${GEN}`)).body.generator.origin, 'script')
  assert.equal(await treeHash(roots.agents), before, 'nada escrito na main')
})

test('erros: produto, gerador e trabalho desconhecidos', async () => {
  const t = await testApp(register, [], await rulesRoots())
  cleanups.push(t.cleanup)
  assert.equal((await t.json('/api/products/hyrox-x/rules')).status, 404)
  const wrong = await t.json<{ error: string }>('/api/products/running/rules?generator=nxt-lift-avancado')
  assert.equal(wrong.status, 400)
  assert.match(wrong.body.error, /não é de running/)
  assert.equal((await t.json('/api/products/weight-training/rules?root=w-404')).status, 404)
})

test('catálogo de exercícios: nome, slug, grupo e vídeo (ou null)', async () => {
  const t = await testApp(register, [], await rulesRoots())
  cleanups.push(t.cleanup)
  const { status, body } = await t.json<CatalogExercise[]>('/api/catalog/exercises')
  assert.equal(status, 200)
  assert.deepEqual(body, [
    { name: 'Leg Press 45°', slug: 'leg-press-45', group: 'QUAD', video: 'https://v/lp' },
    { name: 'Afundo BW', slug: 'afundo-bw', group: 'QUAD', video: null },
  ])
})
