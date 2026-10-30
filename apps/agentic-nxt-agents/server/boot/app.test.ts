import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp, discoverFeatures } from './app.js'
import { assertSafeHost, loadConfig } from './config.js'
import type { AppContext } from './context.js'

const FEATURES = fileURLToPath(new URL('./__fixtures__/server/', import.meta.url))
const ctx = { roots: { app: '/a', mastra: '/m', agents: '/g' }, dataDir: '/data' } as unknown as AppContext

test('descobre só as pastas com routes.ts (fora boot, _* e sem routes)', async () => {
  assert.deepEqual((await discoverFeatures(FEATURES)).map((f) => f.name), ['example'])
})

test('GET /api/health 200 e a feature de exemplo registrada', async () => {
  const { app, features } = await createApp(ctx, { featuresDir: FEATURES })
  assert.deepEqual(features, ['example'])
  const health = await app.request('/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { ok: true, features: ['example'], roots: ctx.roots, dataDir: '/data' })
  const ex = await app.request('/api/example')
  assert.deepEqual(await ex.json(), { feature: 'example', dataDir: '/data' })
})

test('com token, /api exige x-nxtag-token ou ?token=', async () => {
  const { app } = await createApp(ctx, { featuresDir: FEATURES, token: 's3cret' })
  assert.equal((await app.request('/api/health')).status, 401)
  assert.equal((await app.request('/api/health', { headers: { 'x-nxtag-token': 'errado' } })).status, 401)
  assert.equal((await app.request('/api/health', { headers: { 'x-nxtag-token': 's3cret' } })).status, 200)
  assert.equal((await app.request('/api/example?token=s3cret')).status, 200)
})

test('config NXTAG_*: defaults, repos sobrescritos e token obrigatório fora do loopback', () => {
  const cfg = loadConfig({ NXTAG_CODE_DIR: '/c', NXTAG_MASTRA_REPO: '/w/nxtapp-vps-x' })
  assert.equal(cfg.port, 4748)
  assert.equal(cfg.host, '127.0.0.1')
  assert.equal(cfg.kbVault, 'nxt')
  assert.match(cfg.dataDir, /\.local\/state\/agentic-nxt-agents$/)
  assert.deepEqual(cfg.repos, { app: '/c/nxt-app-workout', mastra: '/w/nxtapp-vps-x', agents: '/c/nxt-training-agents' })
  assert.equal(loadConfig({ NXTAG_DATA_DIR: '/d' }).dataDir, '/d')
  assert.throws(() => assertSafeHost({ host: '0.0.0.0' }), /NXTAG_TOKEN/)
  assert.doesNotThrow(() => assertSafeHost({ host: '0.0.0.0', token: 't' }))
  assert.doesNotThrow(() => assertSafeHost({ host: '127.0.0.1' }))
})
