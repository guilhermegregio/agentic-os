import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addPreset, catalog, modeOf, PresetError, presets, removePreset } from './commands.js'
import { configureDevtools } from './config.js'

let root: string
let repo: string

before(() => {
  root = mkdtempSync(join(tmpdir(), 'devtools-cmd-'))
  repo = join(root, 'repo')
  mkdirSync(join(repo, 'apps', 'web'), { recursive: true })
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { dev: 'PORT=4757 tsx src/server.ts', test: 'tsx --test' } }))
  writeFileSync(join(repo, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
  writeFileSync(join(repo, 'apps', 'web', 'package.json'), JSON.stringify({ name: 'web', scripts: { dev: 'vite --port 5173', lint: 'eslint .' } }))
  configureDevtools({
    resolver: { list: async () => [{ name: 'repo', path: repo }] },
    dataDir: join(root, 'data'),
    cacheDir: join(root, 'cache'),
    procsDir: join(root, 'procs'),
    worktreesDir: join(root, 'worktrees'),
    maxProcs: 8,
    nxTimeoutMs: 30_000,
  })
})

after(() => rmSync(root, { recursive: true, force: true }))

test('modeOf: dev/start/serve/preview/watch/storybook e --watch são serve', () => {
  for (const label of ['dev', 'dev:mock', 'start', 'serve', 'preview', 'watch', 'storybook']) assert.equal(modeOf(label, 'x'), 'serve', label)
  assert.equal(modeOf('test', 'vitest --watch'), 'serve')
  assert.equal(modeOf('build', 'vite build'), 'run')
  assert.equal(modeOf('developer', 'x'), 'run')
})

test('catalog: scripts da raiz e do subprojeto com porta e modo', async () => {
  const cat = await catalog('repo')
  assert.ok(cat)
  assert.deepEqual(cat.targets.map((t) => t.id), ['root', 'apps/web'])
  assert.deepEqual(cat.targets[0].commands, [
    { id: 'script:dev', label: 'dev', cmd: 'pnpm run dev', source: 'script', mode: 'serve', port: 4757 },
    { id: 'script:test', label: 'test', cmd: 'pnpm run test', source: 'script', mode: 'run' },
  ])
  assert.deepEqual(cat.targets[1].commands, [
    { id: 'script:apps/web:dev', label: 'dev', cmd: 'pnpm -C apps/web run dev', source: 'script', mode: 'serve', port: 5173 },
    { id: 'script:apps/web:lint', label: 'lint', cmd: 'pnpm -C apps/web run lint', source: 'script', mode: 'run' },
  ])
  assert.equal(await catalog('desconhecido'), null)
})

test('presets: casam pelo alvo; alvo sumido cai na raiz; remoção por projeto', async () => {
  const web = await addPreset('repo', { label: 'e2e', cmd: 'pnpm exec playwright test', target: 'apps/web' })
  const gone = await addPreset('repo', { label: 'storybook', cmd: 'storybook dev -p 6006', mode: 'serve', target: 'apps/sumiu' })
  assert.equal(web.mode, 'run')
  assert.equal(web.cwd, repo)

  const cat = (await catalog('repo'))!
  const byTarget = (id: string) => cat.targets.find((t) => t.id === id)!.commands.filter((c) => c.source === 'preset')
  assert.deepEqual(byTarget('apps/web'), [{ id: web.id, label: 'e2e', cmd: 'pnpm exec playwright test', source: 'preset', mode: 'run' }])
  assert.deepEqual(byTarget('root'), [{ id: gone.id, label: 'storybook', cmd: 'storybook dev -p 6006', source: 'preset', mode: 'serve', port: 6006 }])

  assert.equal(await removePreset('outro', web.id), false)
  assert.equal(await removePreset('repo', web.id), true)
  assert.deepEqual((await presets()).map((p) => p.id), [gone.id])
})

test('addPreset: valida projeto e campos', async () => {
  await assert.rejects(addPreset('desconhecido', { label: 'x', cmd: 'y' }), (e: unknown) => e instanceof PresetError && e.status === 404)
  await assert.rejects(addPreset('repo', { label: ' ', cmd: 'y' }), (e: unknown) => e instanceof PresetError && e.status === 400)
})
