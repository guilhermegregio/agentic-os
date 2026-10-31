import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { AccessError, defineCapabilities } from './capabilities.js'
import { createAudit } from './audit.js'
import { demoCaps, tmp } from './fixtures.test-helpers.js'

test('capacidades por papel: *, lista e except', () => {
  const caps = demoCaps()
  assert.deepEqual(caps.roles, ['admin', 'operator', 'reviewer', 'reader'])
  assert.deepEqual(caps.capsOf('admin'), ['view', 'edit', 'run', 'deploy', 'access:manage'])
  assert.deepEqual(caps.capsOf('operator'), ['view', 'edit', 'run'])
  assert.deepEqual(caps.capsOf('reviewer'), ['view', 'run'])
  assert.deepEqual(caps.capsOf('reader'), ['view'])
  assert.deepEqual(caps.capsOf('ghost'), [])
  assert.equal(caps.isCap('deploy'), true)
  assert.equal(caps.isCap('nope'), false)
  assert.equal(caps.isRole('reader'), true)
  assert.equal(caps.can(caps.capsOf('reader'), 'edit'), false)
})

test('grantOf: papel manda; sem papel, só capacidades conhecidas', () => {
  const caps = demoCaps()
  assert.deepEqual(caps.grantOf({ role: 'reviewer', capabilities: ['deploy'] }), ['view', 'run'])
  assert.deepEqual(caps.grantOf({ capabilities: ['run', 'velha', 'view'] }), ['view', 'run'])
  assert.deepEqual(caps.grantOf({ role: 'sumiu' }), [])
})

test('resolveGrant: avulso com baseline, sem roleOnly e com pelo menos uma além da baseline', () => {
  const caps = demoCaps()
  assert.deepEqual(caps.resolveGrant({ role: 'operator' }), { role: 'operator', capabilities: ['view', 'edit', 'run'] })
  assert.deepEqual(caps.resolveGrant({ capabilities: ['run', 'edit'] }), { capabilities: ['view', 'edit', 'run'] })
  const code = (fn: () => unknown) => {
    try {
      fn()
    } catch (e) {
      assert.ok(e instanceof AccessError)
      return e.code
    }
    return 'nenhum'
  }
  assert.equal(code(() => caps.resolveGrant({ capabilities: ['view'] })), 'empty_grant')
  assert.equal(code(() => caps.resolveGrant({})), 'empty_grant')
  assert.equal(code(() => caps.resolveGrant({ capabilities: ['edit', 'deploy'] })), 'role_only')
  assert.equal(code(() => caps.resolveGrant({ capabilities: ['access:manage'] })), 'role_only')
  assert.equal(code(() => caps.resolveGrant({ capabilities: ['fly'] })), 'unknown_capability')
  assert.equal(code(() => caps.resolveGrant({ role: 'root' })), 'unknown_role')
})

test('mensagem de negado em pt-BR, com fallback', () => {
  const caps = demoCaps()
  assert.equal(caps.deniedMessage('access:manage'), 'Seu acesso não permite gerenciar os acessos.')
  assert.equal(caps.deniedMessage('run'), 'Seu acesso não permite usar "run".')
})

test('definição com capacidade desconhecida falha cedo', () => {
  assert.throws(() => defineCapabilities({ caps: ['a'], roles: { x: ['a', 'b' as 'a'] } }), /desconhecida "b"/)
  assert.throws(() => defineCapabilities({ caps: ['a'], roles: { x: '*' }, roleOnly: ['z' as 'a'] }), /roleOnly/)
})

test('auditoria: append JSONL 0600 e tail(n) pulando linha quebrada', () => {
  const file = join(tmp('audit'), 'sub', 'audit.jsonl')
  const audit = createAudit({ file, now: () => new Date('2026-10-31T10:00:00Z') })
  assert.deepEqual(audit.tail(), [])
  const e = audit.log({ principalId: 'abc', name: 'Ana', role: 'reader', action: 'entrar', target: null, from: { ip: '100.64.0.2' }, ok: true })
  assert.equal(e.at, '2026-10-31T10:00:00.000Z')
  appendFileSync(file, '{quebrada\n')
  for (let i = 0; i < 5; i++) audit.log({ principalId: null, name: null, action: `a${i}`, ok: i % 2 === 0 })
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(audit.tail(3).map((x) => x.action), ['a2', 'a3', 'a4'])
  const all = audit.tail(100)
  assert.equal(all.length, 6)
  assert.deepEqual(all[0], { principalId: 'abc', name: 'Ana', role: 'reader', action: 'entrar', target: null, from: { ip: '100.64.0.2' }, ok: true, at: '2026-10-31T10:00:00.000Z' })
})
