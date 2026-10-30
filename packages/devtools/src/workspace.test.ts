import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureDevtools } from './config.js'
import { discover, portOf, quickCount } from './workspace.js'

let root: string
let repo: string
const write = (rel: string, body: unknown) => {
  mkdirSync(join(repo, rel, '..'), { recursive: true })
  writeFileSync(join(repo, rel), typeof body === 'string' ? body : JSON.stringify(body))
}

before(() => {
  root = mkdtempSync(join(tmpdir(), 'devtools-ws-'))
  repo = join(root, 'repo')
  write('pnpm-workspace.yaml', 'packages:\n  - apps/*\n  - "packages/*" # libs\n')
  write('apps/web/package.json', { name: 'web', scripts: { dev: 'vite --port 5173', build: 'vite build' } })
  write('apps/api/package.json', { name: 'api', scripts: { dev: 'PORT=4001 tsx watch src/main.ts' } })
  write('packages/flows/project.json', { name: 'flows' })
  mkdirSync(join(repo, 'packages', 'vazio'), { recursive: true })
  configureDevtools({
    resolver: { list: async () => [{ name: 'repo', path: repo, subprojects: [{ name: 'repo-web', subpath: 'apps/web' }, { name: 'repo-old', subpath: 'apps/old' }] }] },
    dataDir: join(root, 'data'),
    cacheDir: join(root, 'cache'),
    procsDir: join(root, 'procs'),
    worktreesDir: join(root, 'worktrees'),
    maxProcs: 8,
    nxTimeoutMs: 30_000,
  })
})

after(() => rmSync(root, { recursive: true, force: true }))

test('portOf: --port, -p e PORT=', () => {
  assert.equal(portOf('vite --port 5173'), 5173)
  assert.equal(portOf('next dev -p 3001'), 3001)
  assert.equal(portOf('PORT=4757 tsx src/server.ts'), 4757)
  assert.equal(portOf('tsx src/server.ts'), undefined)
  assert.equal(portOf(undefined), undefined)
})

test('discover: pnpm-workspace com package.json/project.json, porta do script dev e registro', async () => {
  const ws = await discover(repo, { refresh: true })
  assert.equal(ws.tool, 'pnpm')
  assert.deepEqual(
    ws.subprojects.map((s) => ({ name: s.name, root: s.root, kind: s.kind, port: s.port, registered: s.registered, missing: s.missing })),
    [
      { name: 'api', root: 'apps/api', kind: 'app', port: 4001, registered: false, missing: false },
      { name: 'web', root: 'apps/web', kind: 'app', port: 5173, registered: true, missing: false },
      { name: 'flows', root: 'packages/flows', kind: 'package', port: undefined, registered: false, missing: false },
      { name: 'old', root: 'apps/old', kind: 'app', port: undefined, registered: true, missing: true },
    ],
  )
  assert.deepEqual(ws.subprojects.find((s) => s.name === 'web')?.scripts, ['dev', 'build'])
})

test('quickCount: só pnpm/pastas', async () => {
  assert.equal(await quickCount(repo), 3)
  assert.equal(await quickCount(join(root, 'nao-existe')), 0)
})
