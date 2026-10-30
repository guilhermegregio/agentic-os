import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tmpdir } from 'node:os'
import { configureNxtDomain } from './config.js'
import { defaultRoots, gitInfo, resolveRoots, worktreeRoot } from './registry.js'

test('resolveRoots: main da config sobrescrita repo a repo', () => {
  configureNxtDomain({ roots: defaultRoots('/c') })
  assert.deepEqual(resolveRoots({ mastra: '/w/nxtapp-vps-x' }), { app: '/c/nxt-app-workout', mastra: '/w/nxtapp-vps-x', agents: '/c/nxt-training-agents' })
  assert.equal(worktreeRoot('/w', 'agents', 'feat/a'), '/w/nxt-training-agents-feat-a')
})

test('gitInfo fora de um repo devolve nulos', async () => {
  const g = await gitInfo(tmpdir())
  assert.equal(g.sha, null)
  assert.equal(g.dirty, false)
})
