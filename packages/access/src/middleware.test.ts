import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { Hono } from 'hono'
import { accessMiddleware, deviceFromUserAgent, isTrueLoopback, type AccessEnv } from './middleware.js'
import { createTokenStore } from './store.js'
import { createAudit } from './audit.js'
import { demoCaps, tmp } from './fixtures.test-helpers.js'

const caps = demoCaps()
type C = typeof caps.$cap
type R = typeof caps.$role

async function setup(o: { loopbackRole?: R | null; envToken?: string } = {}) {
  const dir = tmp('mw')
  const store = createTokenStore({ file: join(dir, 'tokens.json'), prefix: 'demo', capabilities: caps })
  const audit = createAudit({ file: join(dir, 'audit.jsonl') })
  const access = accessMiddleware({ app: 'demo', store, capabilities: caps, loopbackRole: o.loopbackRole === undefined ? 'operator' : o.loopbackRole, envToken: o.envToken, audit })
  const app = new Hono<AccessEnv<C, R>>()
  app.use('/api/*', access)
  app.get('/api/me', access.requireAuth(), (c) => c.json(c.get('principal')!))
  app.post('/api/edit', access.requireCap('edit'), (c) => c.json({ ok: true }))
  app.post('/api/deploy', access.requireCap('deploy'), (c) => c.json({ ok: true }))
  app.post('/api/tokens', access.requireCap('access:manage'), (c) => c.json({ ok: true }))
  const req = (path: string, init: { method?: string; headers?: Record<string, string>; ip?: string } = {}) =>
    app.request(path, { method: init.method ?? 'GET', headers: init.headers }, { incoming: { socket: { remoteAddress: init.ip ?? '100.64.0.9' } } })
  return { store, audit, access, app, req }
}

test('loopback de verdade × proxy', () => {
  const h = (o: Record<string, string> = {}) => new Headers(o)
  assert.equal(isTrueLoopback('127.0.0.1', h()), true)
  assert.equal(isTrueLoopback('::1', h()), true)
  assert.equal(isTrueLoopback('::ffff:127.0.0.1', h()), true)
  assert.equal(isTrueLoopback('100.64.0.2', h()), false)
  assert.equal(isTrueLoopback(undefined, h()), false)
  assert.equal(isTrueLoopback('127.0.0.1', h({ 'X-Forwarded-For': '100.64.0.2' })), false)
  assert.equal(isTrueLoopback('127.0.0.1', h({ Forwarded: 'for=100.64.0.2' })), false)
  assert.equal(isTrueLoopback('127.0.0.1', h({ 'Tailscale-User-Login': 'ana@x' })), false)
  assert.equal(isTrueLoopback('::1', h({ 'tailscale-user-name': 'Ana' })), false)
})

test('loopback sem token vale o loopbackRole; via proxy dá 401', async () => {
  const { req } = await setup()
  const me = await req('/api/me', { ip: '127.0.0.1' })
  assert.equal(me.status, 200)
  const p = await me.json()
  assert.equal(p.via, 'loopback')
  assert.equal(p.role, 'operator')
  assert.ok(!p.caps.includes('deploy'))
  assert.equal((await req('/api/edit', { method: 'POST', ip: '127.0.0.1' })).status, 200)

  for (const headers of <Record<string, string>[]>[{ 'x-forwarded-for': '100.64.0.2' }, { forwarded: 'for=100.64.0.2' }, { 'tailscale-user-login': 'ana@x' }]) {
    const r = await req('/api/edit', { method: 'POST', ip: '127.0.0.1', headers })
    assert.equal(r.status, 401, JSON.stringify(headers))
  }
  assert.equal((await req('/api/me', { ip: '100.64.0.2' })).status, 401)
})

test('loopback: publicar e gerenciar acessos dão 403 mesmo na máquina; com token admin passam', async () => {
  const { req, store } = await setup()
  const d = await req('/api/deploy', { method: 'POST', ip: '127.0.0.1' })
  assert.equal(d.status, 403)
  assert.deepEqual(await d.json(), { error: 'Seu acesso não permite publicar.', code: 'forbidden', missing: 'deploy', role: 'operator' })
  assert.equal((await req('/api/tokens', { method: 'POST', ip: '127.0.0.1' })).status, 403)
  const { token } = await store.create({ name: 'admin', role: 'admin' })
  const headers = { 'x-demo-token': token }
  assert.equal((await req('/api/deploy', { method: 'POST', ip: '127.0.0.1', headers })).status, 200)
  assert.equal((await req('/api/tokens', { method: 'POST', ip: '127.0.0.1', headers })).status, 200)
})

test('loopbackRole null: loopback também precisa de token', async () => {
  const { req } = await setup({ loopbackRole: null })
  const r = await req('/api/me', { ip: '127.0.0.1' })
  assert.equal(r.status, 401)
  assert.equal((await r.json()).code, 'unauthenticated')
})

test('401 por motivo: sem token, inválido, revogado, vencido — token ruim não cai para loopback', async () => {
  const { req, store } = await setup()
  const none = await req('/api/me')
  assert.deepEqual(await none.json(), { error: 'Entre com um token para continuar.', code: 'unauthenticated' })

  const bad = await req('/api/me', { ip: '127.0.0.1', headers: { 'x-demo-token': 'demo_aaaaaaaa_' + 'x'.repeat(43) } })
  assert.equal(bad.status, 401, 'token inválido no loopback não vira operador')
  assert.match((await bad.json()).error, /^Token inválido/)

  const a = await store.create({ name: 'a', role: 'reader' })
  await store.revoke(a.record.id, { by: 'Gregio' })
  const rev = await req(`/api/me?token=${a.token}`)
  const rb = await rev.json()
  assert.equal(rev.status, 401)
  assert.equal(rb.code, 'revoked')
  assert.match(rb.error, /^Acesso revogado por Gregio em .+\. Peça um novo acesso ao admin\.$/)

  const b = await store.create({ name: 'b', role: 'reader', expiresAt: new Date(Date.now() - 1000) })
  const exp = await req('/api/me', { headers: { 'x-demo-token': b.token } })
  assert.equal((await exp.json()).error, 'Acesso vencido. Peça um novo acesso ao admin.')
})

test('403 com a capacidade que falta, por papel, e o negado entra na auditoria', async () => {
  const { req, store, audit } = await setup()
  const reader = await store.create({ name: 'Leitor', role: 'reader' })
  const r = await req('/api/edit', { method: 'POST', headers: { 'x-demo-token': reader.token, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' } })
  assert.equal(r.status, 403)
  const body = await r.json()
  assert.equal(body.error, 'Seu acesso não permite editar.')
  assert.equal(body.missing, 'edit')
  const last = audit.tail(1)[0]
  assert.equal(last.ok, false)
  assert.equal(last.principalId, reader.record.id)
  assert.equal(last.name, 'Leitor')
  assert.equal(last.role, 'reader')
  assert.equal(last.action, 'POST /api/edit')
  assert.deepEqual(last.from, { ip: '100.64.0.9', device: 'iPhone' })
  assert.deepEqual(last.detail, { status: 403, missing: 'edit' })

  const op = await store.create({ name: 'Op', role: 'operator' })
  assert.equal((await req('/api/edit', { method: 'POST', headers: { 'x-demo-token': op.token } })).status, 200)
  assert.equal((await req('/api/deploy', { method: 'POST', headers: { 'x-demo-token': op.token } })).status, 403)

  const avulso = await store.create({ name: 'Av', capabilities: ['edit'] })
  assert.equal((await req('/api/edit', { method: 'POST', headers: { 'x-demo-token': avulso.token } })).status, 200)

  const me = await (await req('/api/me', { headers: { 'x-demo-token': reader.token } })).json()
  assert.deepEqual([me.via, me.role, me.caps], ['token', 'reader', ['view']])
  assert.ok(!('salt' in me.record) && !('hash' in me.record))
})

test('auditoria: 401 com token apresentado entra; sem token nenhum, não', async () => {
  const { req, audit } = await setup()
  await req('/api/edit', { method: 'POST' })
  assert.equal(audit.tail().length, 0)
  await req('/api/edit', { method: 'POST', headers: { 'x-demo-token': 'qualquer' } })
  assert.deepEqual(audit.tail(1)[0].detail, { status: 401, reason: 'invalid' })
})

test('token do ambiente vale como admin, via env', async () => {
  const { req } = await setup({ envToken: 'legado-123' })
  const me = await (await req('/api/me', { headers: { 'x-demo-token': 'legado-123' } })).json()
  assert.deepEqual([me.id, me.via, me.role], ['env', 'env', 'admin'])
  assert.deepEqual(me.caps, [...caps.caps])
  assert.equal((await req('/api/deploy', { method: 'POST', headers: { 'x-demo-token': 'legado-123' } })).status, 200)
  assert.equal((await req('/api/me', { headers: { 'x-demo-token': 'legado-124' } })).status, 401)
})

test('access.audit grava em nome do principal; deviceFromUserAgent', async () => {
  const { app, access, audit, store } = await setup()
  app.post('/api/do', access.requireCap('run'), (c) => {
    access.audit(c, 'rodar', { target: 'job-1' })
    return c.json({ can: access.can(c, 'deploy') })
  })
  const { token, record } = await store.create({ name: 'Rev', role: 'reviewer' })
  const r = await app.request('/api/do', { method: 'POST', headers: { 'x-demo-token': token } }, { incoming: { socket: { remoteAddress: '100.64.0.3' } } })
  assert.deepEqual(await r.json(), { can: false })
  const e = audit.tail(1)[0]
  assert.deepEqual([e.principalId, e.action, e.target, e.ok], [record.id, 'rodar', 'job-1', true])
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile'), 'Android')
  assert.equal(deviceFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'), 'Mac')
  assert.equal(deviceFromUserAgent(undefined), undefined)
})
