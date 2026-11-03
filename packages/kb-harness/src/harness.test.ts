import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureKbHarness } from './config.js'
import { invalidateConfig, parseFrontmatter, plans, resolveContract } from './harness.js'

// Recorte do `_plan.md` real: listas inline e em bloco, nulos, comentários inline.
const PLAN_MD = `---
id: pessoal-plan-demo
type: plan
title: "Plano demo (fixture)"
plan: demo
status: approved                   # draft → ready-for-review → approved → in-progress → done
approved_by: Fulano (chat)
projects: [demo-app]
groups: []
stack: [typescript, node]
contracts: [demo-app/behaviors/login.feature.md]
owner: null
archived: false
worktree: ~
scope:
  - packages/x/**
  - "apps/y/src/**"
---

# Plano demo

- [x] passo feito
- [ ] gate humano ⛔
`

test('parseFrontmatter: listas, nulos, booleanos, aspas e comentários inline', () => {
  const { fm, body } = parseFrontmatter(PLAN_MD)
  assert.equal(fm.title, 'Plano demo (fixture)')
  assert.equal(fm.status, 'approved')
  assert.equal(fm.approved_by, 'Fulano (chat)')
  assert.deepEqual(fm.projects, ['demo-app'])
  assert.deepEqual(fm.groups, [])
  assert.deepEqual(fm.stack, ['typescript', 'node'])
  assert.deepEqual(fm.contracts, ['demo-app/behaviors/login.feature.md'])
  assert.equal(fm.owner, null)
  assert.equal(fm.archived, false)
  assert.equal(fm.worktree, null)
  assert.deepEqual(fm.scope, ['packages/x/**', 'apps/y/src/**'])
  assert.ok(body.trimStart().startsWith('# Plano demo'))
})

test('parseFrontmatter: sem frontmatter devolve o texto inteiro como corpo', () => {
  assert.deepEqual(parseFrontmatter('# só corpo\n'), { fm: {}, body: '# só corpo\n' })
})

let root: string
let vault: string
let repo: string

before(() => {
  root = mkdtempSync(join(tmpdir(), 'kb-harness-'))
  vault = join(root, 'vault')
  repo = join(root, 'demo-app')
  const plan = join(vault, '30-plans', 'demo')
  mkdirSync(join(plan, 'tasks'), { recursive: true })
  mkdirSync(join(vault, '10-projects', 'demo-app', 'behaviors'), { recursive: true })
  mkdirSync(join(repo, 'behaviors'), { recursive: true })
  writeFileSync(join(vault, '10-projects', 'demo-app', 'behaviors', 'login.feature.md'), '# login\n')
  writeFileSync(join(repo, 'behaviors', 'legado.feature'), 'Feature: legado\n')
  writeFileSync(join(plan, '_plan.md'), PLAN_MD)
  writeFileSync(join(plan, 'tasks', '_task.md'), '---\nid: TEMPLATE\n---\n')
  writeFileSync(
    join(plan, 'tasks', 'T01.md'),
    '---\nid: T01\ntitle: "Primeira"\nstatus: done\ndepends_on: []\nrepo: demo-app\nbranch: T01-demo\n---\n',
  )
  writeFileSync(
    join(plan, 'tasks', 'T02.md'),
    '---\nid: T02\ntitle: "Segunda"\nstatus: todo\ndepends_on: [T01]\nscope:\n  - packages/x/**\ngates:\n  - "pnpm test"\n---\n',
  )

  const kbConfig = join(root, 'kb-config.json')
  writeFileSync(
    kbConfig,
    JSON.stringify({
      vaults: [{ name: 'pessoal', path: vault, visibility: 'private' }],
      projects: [{ name: 'demo-app', path: repo }],
      groups: [],
    }),
  )
  mkdirSync(join(root, 'state'))
  writeFileSync(
    join(root, 'state', 'frozen-contracts.json'),
    JSON.stringify({ entries: [{ plan: 'demo', vault: 'pessoal', file: 'demo-app/behaviors/login.feature.md', frozen_at: '2026-10-30' }] }),
  )
  configureKbHarness({
    kbConfig,
    kbStateDir: join(root, 'state'),
    codeDir: join(root, 'code'),
    worktreesDir: join(root, 'worktrees'),
    activityStaleHours: 6,
    operator: 'teste',
  })
  invalidateConfig()
})

after(() => rmSync(root, { recursive: true, force: true }))

test('resolveContract: .feature.md na casa do vault não é legado', () => {
  const r = resolveContract(vault, 'demo-app/behaviors/login.feature.md', repo)
  assert.equal(r.path, join(vault, '10-projects', 'demo-app', 'behaviors', 'login.feature.md'))
  assert.equal(r.exists, true)
  assert.equal(r.legacy, false)
})

test('resolveContract: .feature no repo do projeto é legado', () => {
  const r = resolveContract(vault, 'behaviors/legado.feature', repo)
  assert.equal(r.path, join(repo, 'behaviors', 'legado.feature'))
  assert.equal(r.exists, true)
  assert.equal(r.legacy, true)
})

test('resolveContract: inexistente cai no primeiro candidato (casa do vault)', () => {
  const r = resolveContract(vault, 'demo-app/behaviors/nada.feature.md', repo)
  assert.equal(r.path, join(vault, '10-projects', 'demo-app', 'behaviors', 'nada.feature.md'))
  assert.equal(r.exists, false)
  assert.equal(r.legacy, false)
})

test('plans: plano fixture com 2 tasks, DAG e ready-set', async () => {
  const rows = await plans()
  assert.equal(rows.length, 1)
  const p = rows[0]
  assert.equal(p.slug, 'demo')
  assert.equal(p.vault, 'pessoal')
  assert.equal(p.visibility, 'private')
  assert.equal(p.status, 'approved')
  assert.deepEqual(p.projects, ['demo-app'])
  assert.deepEqual(
    p.tasks.map((t) => ({ id: t.id, status: t.status, dependsOn: t.dependsOn, ready: t.ready })),
    [
      { id: 'T01', status: 'done', dependsOn: [], ready: false },
      { id: 'T02', status: 'todo', dependsOn: ['T01'], ready: true },
    ],
  )
  assert.deepEqual(p.tasks[1].scope, ['packages/x/**'])
  assert.deepEqual(p.tasks[1].gates, ['pnpm test'])
  assert.deepEqual(p.ready, ['T02'])
  assert.deepEqual(p.progress, { done: 1, total: 2, source: 'tasks' })
  assert.equal(p.openGates, 1)
  assert.deepEqual(p.frozen, [{ file: 'demo-app/behaviors/login.feature.md', frozenAt: '2026-10-30' }])
  assert.equal(p.contractFiles.length, 1)
  assert.equal(p.contractFiles[0].exists, true)
  assert.equal(p.contractFiles[0].warning, undefined)
  assert.equal(p.archived, false)
})

test('parseFrontmatter: lista inline com comentário no fim e vírgula dentro de aspas', () => {
  const md = [
    '---',
    'contracts: [] # nenhum ainda',
    'depends_on: [T01, T02] # ordem',
    'gates: ["pnpm nx run-many -t typecheck,test,lint", \'echo "a, b"\']',
    'tags: [a, "b]c", d]   # ] no comentário',
    '---',
    'corpo',
  ].join('\n')
  const { fm } = parseFrontmatter(md)
  assert.deepEqual(fm.contracts, [])
  assert.deepEqual(fm.depends_on, ['T01', 'T02'])
  assert.deepEqual(fm.gates, ['pnpm nx run-many -t typecheck,test,lint', 'echo "a, b"'])
  assert.deepEqual(fm.tags, ['a', 'b]c', 'd'])
})
