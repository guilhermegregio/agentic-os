import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTokenStore } from './store.js'
import { generateToken, hashSecret, parseToken, verifySecret } from './token.js'
import { AccessError } from './capabilities.js'
import { createOneTimeCodes } from './codes.js'
import { demoCaps, tmp } from './fixtures.test-helpers.js'

test('token: formato <prefixo>_<id>_<segredo>, id base32 de 8 e segredo de 32 bytes', () => {
  const { token, id, secret } = generateToken('demo')
  assert.match(token, /^demo_[a-z2-7]{8}_[A-Za-z0-9_-]{43}$/)
  assert.equal(Buffer.from(secret, 'base64url').length, 32)
  assert.deepEqual(parseToken(token), { prefix: 'demo', id, secret })
  assert.equal(parseToken('demo_curto_x'), null)
  assert.equal(parseToken(''), null)
  assert.throws(() => generateToken('Demo_X'))
})

test('hash e verify: scrypt com sal por token', async () => {
  const a = await hashSecret('segredo')
  const b = await hashSecret('segredo')
  assert.notEqual(a.salt, b.salt)
  assert.notEqual(a.hash, b.hash)
  assert.equal(await verifySecret('segredo', a.salt, a.hash), true)
  assert.equal(await verifySecret('Segredo', a.salt, a.hash), false)
})

test('store: cria, verifica e nunca guarda o segredo', async () => {
  const file = join(tmp('store'), 'nested', 'tokens.json')
  const store = createTokenStore({ file, prefix: 'demo', capabilities: demoCaps() })
  const { token, record } = await store.create({ name: 'Ana · celular', role: 'reviewer', createdBy: 'admin' })
  assert.equal(record.hint, `demo_${record.id}`)
  assert.deepEqual(record.capabilities, ['view', 'run'])
  assert.equal(record.lastUsedAt, undefined)
  const raw = readFileSync(file, 'utf8')
  assert.ok(!raw.includes(parseToken(token)!.secret), 'segredo não pode ir para o arquivo')
  assert.ok(!JSON.stringify(store.list()).includes('"hash"'), 'list não expõe hash')

  const ok = await store.verify(token, { ip: '100.64.0.7', device: 'iPhone' })
  assert.equal(ok?.id, record.id)
  assert.equal(ok?.lastSeenFrom?.device, 'iPhone')
  assert.ok(ok?.lastUsedAt)

  assert.equal(await store.verify(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')), null, 'segredo errado')
  assert.equal(await store.verify('outro_' + token.slice(5)), null, 'prefixo errado')
  assert.equal(await store.verify('lixo'), null)
})

test('store: revogado e vencido dizem o motivo, só depois do segredo bater', async () => {
  let clock = new Date('2026-10-31T12:00:00Z')
  const store = createTokenStore({ file: join(tmp('rev'), 'tokens.json'), prefix: 'demo', now: () => clock })
  const a = await store.create({ name: 'a', role: 'admin' })
  const b = await store.create({ name: 'b', capabilities: ['view'], expiresAt: '2026-11-01T12:00:00Z' })

  assert.equal((await store.check(a.token)).ok, true)
  await store.revoke(a.record.id, { by: 'Gregio' })
  const r = await store.check(a.token)
  assert.equal(r.ok, false)
  assert.ok(!r.ok && r.reason === 'revoked' && r.record.revokedBy === 'Gregio' && r.record.revokedAt)
  const forged = `demo_${a.record.id}_${'x'.repeat(43)}`
  assert.deepEqual(await store.check(forged), { ok: false, reason: 'invalid' }, 'sem o segredo não revela que foi revogado')

  assert.equal((await store.check(b.token)).ok, true)
  clock = new Date('2026-11-01T12:00:01Z')
  const e = await store.check(b.token)
  assert.ok(!e.ok && e.reason === 'expired')
  assert.equal(await store.verify(b.token), null)
  assert.equal(await store.revoke('naoexiste'), null)
})

test('store: lastUsedAt com debounce', async () => {
  let clock = new Date('2026-10-31T12:00:00Z')
  const file = join(tmp('touch'), 'tokens.json')
  const store = createTokenStore({ file, prefix: 'demo', touchDebounceMs: 60_000, now: () => clock })
  const { token } = await store.create({ name: 'x', role: 'reader' })
  const from = { ip: '100.64.0.1', device: 'Mac' }
  const first = (await store.verify(token, from))!.lastUsedAt
  const m1 = statSync(file).mtimeMs
  clock = new Date('2026-10-31T12:00:30Z')
  assert.equal((await store.verify(token, from))!.lastUsedAt, first, 'dentro do debounce não regrava')
  assert.equal(statSync(file).mtimeMs, m1)
  assert.equal((await store.verify(token, { ip: '100.64.0.2', device: 'Mac' }))!.lastSeenFrom?.ip, '100.64.0.2', 'origem nova grava na hora')
  clock = new Date('2026-10-31T12:02:00Z')
  assert.equal((await store.verify(token, { ip: '100.64.0.2', device: 'Mac' }))!.lastUsedAt, clock.toISOString())
})

test('store atômico: arquivo 0600, sem tmp sobrando, e relido quando outro processo grava', async () => {
  const dir = tmp('atomic')
  const file = join(dir, 'tokens.json')
  const server = createTokenStore({ file, prefix: 'demo' })
  assert.deepEqual(server.list(), [])
  const cli = createTokenStore({ file, prefix: 'demo' })
  const { token } = await Promise.all([cli.create({ name: 'admin', role: 'admin' }), cli.create({ name: 'b', role: 'reader' })]).then((r) => r[0])
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(dir), ['tokens.json'])
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).tokens.length, 2)
  assert.equal(server.list().length, 2, 'o servidor enxerga o que a CLI criou')
  assert.ok(await server.verify(token))
  await cli.revoke(server.list().find((t) => t.name === 'admin')!.id)
  assert.equal(await server.verify(token), null, 'revogado por outro processo vale no próximo pedido')
  writeFileSync(file, '{"tokens":[]}')
  assert.equal(server.list().length, 0)
})

test('store com capacidades: recusa avulso com capacidade só de papel e nada é criado', async () => {
  const file = join(tmp('caps'), 'tokens.json')
  const store = createTokenStore({ file, prefix: 'demo', capabilities: demoCaps() })
  await assert.rejects(store.create({ name: 'x', capabilities: ['view', 'deploy'] }), (e: unknown) => e instanceof AccessError && e.code === 'role_only' && /só no papel admin/.test(e.message))
  await assert.rejects(store.create({ name: 'x', capabilities: ['access:manage', 'edit'] }), AccessError)
  await assert.rejects(store.create({ name: 'x', role: 'root' }), /Papel desconhecido/)
  await assert.rejects(store.create({ name: ' ', role: 'admin' }), /nome/)
  await assert.rejects(store.create({ name: 'x', role: 'admin', expiresAt: 'amanhã' }), /Validade/)
  assert.equal(store.list().length, 0)
  const ok = await store.create({ name: 'avulso', capabilities: ['run'] })
  assert.deepEqual(ok.record.capabilities, ['view', 'run'], 'baseline sempre entra')
  assert.equal(ok.record.role, undefined)
})

test('códigos de uso único: valem uma vez e vencem', () => {
  let t = 0
  const codes = createOneTimeCodes<string>({ ttlMs: 10 * 60_000, now: () => t })
  const a = codes.issue('tok-a')
  assert.deepEqual(codes.redeem(a.code), { ok: true, value: 'tok-a' })
  assert.deepEqual(codes.redeem(a.code), { ok: false, reason: 'used' })
  const b = codes.issue('tok-b')
  t = 10 * 60_000 + 1
  assert.deepEqual(codes.redeem(b.code), { ok: false, reason: 'expired' })
  assert.deepEqual(codes.redeem('nada'), { ok: false, reason: 'unknown' })
})
