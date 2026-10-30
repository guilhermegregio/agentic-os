import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePorcelain } from './worktrees.js'

const PORCELAIN = `worktree /home/u/code/app
HEAD 5060176a1b2c3d4e5f60718293a4b5c6d7e8f901
branch refs/heads/main

worktree /home/u/code/worktrees/app-T03-feat
HEAD 9f32763aabbccddeeff00112233445566778899
branch refs/heads/T03-feat

worktree /home/u/code/worktrees/app-detached
HEAD 1ec2129ffeeddccbbaa99887766554433221100
detached

`

test('parsePorcelain: primeiro é o principal, HEAD curto, branch sem refs/heads', () => {
  assert.deepEqual(parsePorcelain(PORCELAIN), [
    { path: '/home/u/code/app', isMain: true, exists: true, head: '5060176', branch: 'main' },
    { path: '/home/u/code/worktrees/app-T03-feat', isMain: false, exists: true, head: '9f32763', branch: 'T03-feat' },
    { path: '/home/u/code/worktrees/app-detached', isMain: false, exists: true, head: '1ec2129' },
  ])
})

test('parsePorcelain: saída vazia não gera worktree', () => {
  assert.deepEqual(parsePorcelain(''), [])
})
