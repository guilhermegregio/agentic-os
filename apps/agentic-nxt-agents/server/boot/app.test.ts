import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp, discoverFeatures } from './app.js'
import { assertSafeHost, loadConfig, resolveHost } from './config.js'
import type { AppContext } from './context.js'

const FEATURES = fileURLToPath(new URL('./__fixtures__/server/', import.meta.url))
const ctx = { roots: { app: '/a', mastra: '/m', agents: '/g' }, dataDir: mkdtempSync(join(tmpdir(), 'nxtag-app-')) } as unknown as AppContext
/** Pedido com socket (como o `@hono/node-server` entrega). */
const sock = (ip: string) => ({ incoming: { socket: { remoteAddress: ip } } })

test('descobre só as pastas com routes.ts (fora boot, _* e sem routes)', async () => {
  assert.deepEqual((await discoverFeatures(FEATURES)).map((f) => f.name), ['example'])
})

test('GET /api/health 200 e a feature de exemplo registrada', async () => {
  const { app, features } = await createApp(ctx, { featuresDir: FEATURES })
  assert.deepEqual(features, ['example'])
  const health = await app.request('/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { ok: true, features: ['example'], roots: ctx.roots, dataDir: ctx.dataDir })
  const ex = await app.request('/api/example')
  assert.deepEqual(await ex.json(), { feature: 'example', dataDir: ctx.dataDir })
})

test('fora do loopback, /api exige token (x-nxtag-token ou ?token=); NXTAG_TOKEN vale', async () => {
  const { app } = await createApp(ctx, { featuresDir: FEATURES, token: 's3cret' })
  const remote = sock('100.64.0.9')
  assert.equal((await app.request('/api/health', {}, remote)).status, 401)
  assert.equal((await app.request('/api/health', { headers: { 'x-nxtag-token': 'errado' } }, remote)).status, 401)
  assert.equal((await app.request('/api/health', { headers: { 'x-nxtag-token': 's3cret' } }, remote)).status, 200)
  assert.equal((await app.request('/api/example?token=s3cret', {}, remote)).status, 200)
  // loopback de verdade sem token: operador (default)
  assert.equal((await app.request('/api/health', {}, sock('127.0.0.1'))).status, 200)
  // NXTAG_LOOPBACK_ROLE=none: loopback também precisa de token
  const strict = await createApp({ ...ctx, dataDir: mkdtempSync(join(tmpdir(), 'nxtag-app-')) }, { featuresDir: FEATURES, loopbackRole: null })
  assert.equal((await strict.app.request('/api/health', {}, sock('127.0.0.1'))).status, 401)
})

test('feature com rota sem capacidade derruba o boot', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nxtag-feat-'))
  mkdirSync(join(dir, 'solta'))
  writeFileSync(join(dir, 'solta', 'routes.ts'), "export function register(app) { app.post('/api/solta', (c) => c.text('x')) }\n")
  await assert.rejects(createApp({ ...ctx }, { featuresDir: dir }), /rotas sem capacidade declarada.*POST \/api\/solta/)
})

test('config NXTAG_*: defaults, repos sobrescritos e token obrigatório fora do loopback', () => {
  const cfg = loadConfig({ NXTAG_CODE_DIR: '/c', NXTAG_MASTRA_REPO: '/w/nxtapp-vps-x' })
  assert.equal(cfg.port, 4748)
  assert.equal(cfg.host, '127.0.0.1')
  assert.equal(cfg.kbVault, 'nxt')
  assert.match(cfg.dataDir, /\.local\/state\/agentic-nxt-agents$/)
  assert.deepEqual(cfg.repos, { app: '/c/nxt-app-workout', mastra: '/w/nxtapp-vps-x', agents: '/c/nxt-training-agents' })
  assert.equal(loadConfig({ NXTAG_DATA_DIR: '/d' }).dataDir, '/d')
  assert.equal(cfg.loopbackRole, 'operador')
  assert.equal(loadConfig({ NXTAG_LOOPBACK_ROLE: 'none' }).loopbackRole, null)
  assert.equal(loadConfig({ NXTAG_LOOPBACK_ROLE: 'validador' }).loopbackRole, 'validador')
  assert.throws(() => loadConfig({ NXTAG_LOOPBACK_ROLE: 'chefe' }), /NXTAG_LOOPBACK_ROLE/)
})

// Cenário: "Não sobe fora do loopback sem nenhum token"
test('assertSafeHost: fora do loopback exige um token cadastrado ou NXTAG_TOKEN', () => {
  assert.throws(() => assertSafeHost({ host: '0.0.0.0' }), /crie um token antes/)
  assert.throws(() => assertSafeHost({ host: '100.64.0.1', tokens: 0 }), /NXTAG_TOKEN/)
  assert.doesNotThrow(() => assertSafeHost({ host: '0.0.0.0', token: 't' }))
  assert.doesNotThrow(() => assertSafeHost({ host: '100.64.0.1', tokens: 1 }))
  assert.doesNotThrow(() => assertSafeHost({ host: '127.0.0.1' }))
  assert.doesNotThrow(() => assertSafeHost({ host: '::1' }))
})

// Cenário: "Endereço do Tailscale"
test('NXTAG_HOST=tailscale resolve o IPv4 do Tailscale e falha claro sem ele', () => {
  assert.equal(resolveHost('127.0.0.1', () => assert.fail('não chama o tailscale')), '127.0.0.1')
  assert.equal(resolveHost('tailscale', () => '100.101.102.103\n'), '100.101.102.103')
  assert.throws(
    () =>
      resolveHost('tailscale', () => {
        throw new Error('spawn tailscale ENOENT')
      }),
    /NXTAG_HOST=tailscale.*tailscale ip -4.*ENOENT.*tailscale up/,
  )
  assert.throws(() => resolveHost('tailscale', () => ''), /não tem IPv4/)
})
