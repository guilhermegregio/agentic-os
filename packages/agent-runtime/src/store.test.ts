import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureRuntime, createRuntimeConfig } from './config-core.js'
import { emptyTally } from './pricing.js'
import * as store from './store.js'

let dir: string

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agent-runtime-store-'))
  configureRuntime(createRuntimeConfig({ envPrefix: 'TEST', dataDir: dir, env: {} }))
  await store.boot()
})

after(async () => {
  await rm(dir, { recursive: true, force: true })
})

const meta = (id: string, state = 'idle'): store.SessionMeta => ({
  id,
  title: 'teste',
  cwd: '/tmp',
  permissionMode: 'default',
  state,
  createdAt: 1,
  updatedAt: 2,
  turns: 1,
  tally: emptyTally(),
  contextTokens: 0,
  contextWindow: 200_000,
  lastSeq: 2,
})

test('grava meta.json e events.jsonl na pasta da sessão e relê com since', async () => {
  store.appendEvents('s1', [
    { seq: 1, ts: 1, type: 'user', text: 'oi' },
    { seq: 2, ts: 2, type: 'assistant', text: 'olá' },
  ])
  // a escrita é enfileirada por sessão: o saveMeta só resolve depois do append
  await store.saveMeta(meta('s1'))

  const onDisk = JSON.parse(await readFile(join(dir, 'sessions', 's1', 'meta.json'), 'utf8'))
  assert.equal(onDisk.id, 's1')
  assert.equal(onDisk.lastSeq, 2)

  assert.deepEqual((await store.readEvents('s1')).map((e) => e.seq), [1, 2])
  assert.deepEqual((await store.readEvents('s1', 1)).map((e) => e.text), ['olá'])
  assert.deepEqual(await store.readEvents('inexistente'), [])
})

test('rebuild reconstrói o índice pelos meta.json e fecha sessões que estavam rodando', async () => {
  await store.saveMeta(meta('s2', 'running'))
  await store.rebuild()
  assert.deepEqual(store.listMeta().map((m) => m.id).sort(), ['s1', 's2'])
  assert.equal(store.getMeta('s2')?.state, 'closed')

  const index = JSON.parse(await readFile(join(dir, 'sessions', 'index.json'), 'utf8'))
  assert.equal(index.version, 1)
  assert.equal(index.sessions.length, 2)
})

test('removeSession apaga a pasta e um saveMeta atrasado não a ressuscita', async () => {
  await store.removeSession('s2')
  await store.saveMeta(meta('s2'))
  assert.equal(store.getMeta('s2'), undefined)
  await assert.rejects(readFile(join(dir, 'sessions', 's2', 'meta.json'), 'utf8'))
})
