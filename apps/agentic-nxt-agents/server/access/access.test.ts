import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { AuditEntry, TokenRecord } from '@agentic-os/access'
import { createApp } from '../boot/app.js'
import type { AppContext } from '../boot/context.js'
import { createAccess } from './access.js'
import { CAPS, parseLoopbackRole } from './caps.js'
import { runCli } from './cli.js'
import { register as registerAccess } from './routes.js'

const FEATURES = fileURLToPath(new URL('../boot/__fixtures__/server/', import.meta.url))

/** Pedido "de verdade": com socket (o `@hono/node-server` põe `env.incoming`). */
const sock = (ip = '127.0.0.1') => ({ incoming: { socket: { remoteAddress: ip } } })

async function boot(opts: { loopbackRole?: 'operador' | null; token?: string; now?: () => Date } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'nxtag-access-'))
  const access = createAccess({ dataDir, envToken: opts.token, loopbackRole: opts.loopbackRole === undefined ? 'operador' : opts.loopbackRole, ...(opts.now ? { now: opts.now } : {}) })
  const ctx = { roots: { app: '/a', mastra: '/m', agents: '/g' }, dataDir, access } as unknown as AppContext
  const { app } = await createApp(ctx, { featuresDir: FEATURES })
  registerAccess(app, ctx)
  const req = (path: string, o: { method?: string; token?: string; ip?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
    app.request(
      path,
      {
        method: o.method ?? 'GET',
        headers: { ...(o.token ? { 'x-nxtag-token': o.token } : {}), ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers },
        ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
      },
      sock(o.ip),
    )
  const mint = async (input: { role?: string; capabilities?: string[]; name?: string }) => (await access.store.create({ name: input.name ?? 'teste', ...input })).token
  const auditLog = () => access.audit.tail(1000) as AuditEntry[]
  return { app, access, dataDir, req, mint, auditLog }
}

test('capacidades e papéis do app', () => {
  assert.deepEqual(CAPS.capsOf('admin'), [...CAPS.caps])
  assert.deepEqual(CAPS.capsOf('operador'), CAPS.caps.filter((c) => c !== 'deploy' && c !== 'acessos:gerenciar'))
  assert.deepEqual(CAPS.capsOf('validador'), ['ver', 'lab:script', 'feedback'])
  assert.deepEqual(CAPS.capsOf('leitura'), ['ver'])
  assert.equal(parseLoopbackRole(undefined), 'operador')
  assert.equal(parseLoopbackRole('none'), null)
  assert.equal(parseLoopbackRole('leitura'), 'leitura')
  assert.throws(() => parseLoopbackRole('chefe'), /NXTAG_LOOPBACK_ROLE=chefe/)
})

// Done: "Sem token em loopback: operador. Com token de leitura: POST dá 403. Com admin: tudo. Via proxy sem token: 401."
test('loopback sem token vale como operador; leitura recebe 403 no POST; admin pode tudo; proxy sem token 401', async () => {
  const t = await boot()

  // Cenário: "Loopback sem token vale como operador"
  const me = await (await t.req('/api/access/me')).json()
  assert.equal(me.principal.role, 'operador')
  assert.equal(me.principal.via, 'loopback')
  assert.equal((await t.req('/api/example')).status, 200)
  assert.equal((await t.req('/api/example', { method: 'POST' })).status, 201)

  // Cenário: "Publicar e gerenciar acessos exigem token admin mesmo na máquina"
  const loopCreate = await t.req('/api/access/tokens', { method: 'POST', body: { name: 'x', role: 'leitura' } })
  assert.equal(loopCreate.status, 403)
  assert.equal((await loopCreate.json()).missing, 'acessos:gerenciar')

  // Cenário: "A API recusa mesmo que a tela seja burlada"
  const leitura = await t.mint({ role: 'leitura', name: 'Só vê' })
  assert.equal((await t.req('/api/example', { token: leitura })).status, 200)
  const denied = await t.req('/api/example', { method: 'POST', token: leitura })
  assert.equal(denied.status, 403)
  const body = await denied.json()
  assert.equal(body.missing, 'trabalhos:criar')
  assert.equal(body.error, 'Seu acesso não permite criar trabalhos.')
  const neg = t.auditLog().find((e) => !e.ok && e.action === 'POST /api/example')
  assert.ok(neg, 'a tentativa negada entra na auditoria')
  assert.equal(neg.name, 'Só vê')
  assert.equal(neg.detail?.status, 403)

  // admin: tudo, inclusive gerenciar acessos
  const admin = await t.mint({ role: 'admin', name: 'Admin' })
  assert.equal((await t.req('/api/example', { method: 'POST', token: admin })).status, 201)
  assert.equal((await t.req('/api/access/tokens', { token: admin })).status, 200)
  assert.equal((await t.req('/api/access/audit', { token: admin })).status, 200)

  // Cenário: "Pedido via proxy nunca conta como loopback"
  for (const headers of <Record<string, string>[]>[{ 'x-forwarded-for': '100.64.0.9' }, { forwarded: 'for=100.64.0.9' }, { 'x-real-ip': '100.64.0.9' }, { 'tailscale-user-login': 'ana@x' }]) {
    const r = await t.req('/api/example', { headers })
    assert.equal(r.status, 401, JSON.stringify(headers))
    assert.equal((await r.json()).code, 'unauthenticated')
  }
  // Cenário: "Sem token fora do loopback"
  assert.equal((await t.req('/api/example', { ip: '100.64.0.9' })).status, 401)
  assert.equal((await t.req('/api/access/me', { ip: '100.64.0.9' })).status, 401)
  assert.equal((await t.req('/api/example', { ip: '100.64.0.9', token: leitura })).status, 200)
  // escrita sem acesso nenhum também entra como negada
  assert.equal((await t.req('/api/example', { method: 'POST', ip: '100.64.0.9' })).status, 401)
  assert.ok(t.auditLog().some((e) => !e.ok && e.action === 'POST /api/example' && e.detail?.status === 401))
})

test('loopback sem acesso automático (NXTAG_LOOPBACK_ROLE=none) e token legado do ambiente', async () => {
  const none = await boot({ loopbackRole: null })
  assert.equal((await none.req('/api/example')).status, 401)
  assert.equal((await none.req('/api/access/me')).status, 401)

  // Cenário: "Token legado do ambiente"
  const env = await boot({ token: 's3cret-legado' })
  const me = await (await env.req('/api/access/me', { token: 's3cret-legado', ip: '100.64.0.9' })).json()
  assert.equal(me.principal.id, 'env')
  assert.equal(me.principal.role, 'admin')
  assert.deepEqual(me.principal.caps, [...CAPS.caps])
  assert.equal((await env.req('/api/example?token=s3cret-legado', { ip: '100.64.0.9' })).status, 200)
  assert.equal((await env.req('/api/example', { token: 'errado', ip: '100.64.0.9' })).status, 401)
})

test('token inválido, revogado e vencido: 401 com o motivo; revogar vale no próximo pedido', async () => {
  let now = new Date('2026-10-31T12:00:00Z')
  const t = await boot({ now: () => now })
  const admin = await t.mint({ role: 'admin', name: 'Admin' })

  const invalid = await t.req('/api/access/login', { method: 'POST', token: 'nxtag_aaaaaaaa_' + 'x'.repeat(43), ip: '100.64.0.9' })
  assert.equal(invalid.status, 401)
  assert.match((await invalid.json()).error, /^Token inválido/)

  const created = await (await t.req('/api/access/tokens', { method: 'POST', token: admin, body: { name: 'Coach Ana · celular', role: 'validador', expiresInDays: 30 } })).json()
  const ana = created.token as string
  assert.equal((await t.req('/api/example', { token: ana, ip: '100.64.0.9' })).status, 200)

  // Cenário: "Revogar" — vale no próximo pedido, entra na auditoria
  const rev = await t.req(`/api/access/tokens/${created.record.id}`, { method: 'DELETE', token: admin })
  assert.equal(rev.status, 200)
  assert.equal((await rev.json()).revokedBy, 'Admin')
  const after = await t.req('/api/example', { token: ana, ip: '100.64.0.9' })
  assert.equal(after.status, 401)
  const ab = await after.json()
  assert.equal(ab.code, 'revoked')
  assert.match(ab.error, /^Acesso revogado por Admin/)
  assert.ok(t.auditLog().some((e) => e.action === 'access.revoke' && e.ok && e.target === created.record.id))
  assert.ok(t.auditLog().some((e) => e.action === 'GET /api/example' && !e.ok && e.detail?.reason === 'revoked'), 'tentativa com token revogado é auditada')
  assert.equal((await t.req('/api/access/tokens/naoexiste', { method: 'DELETE', token: admin })).status, 404)

  // Cenário: "Token vencido"
  const short = await (await t.req('/api/access/tokens', { method: 'POST', token: admin, body: { name: 'curto', role: 'leitura', expiresInDays: 1 } })).json()
  now = new Date(now.getTime() + 2 * 86_400_000)
  const exp = await t.req('/api/example', { token: short.token, ip: '100.64.0.9' })
  assert.equal(exp.status, 401)
  assert.equal((await exp.json()).code, 'expired')
})

test('criar acesso: com papel, avulso (ver + pelo menos 1, nunca deploy/acessos) e segredo só uma vez', async () => {
  const t = await boot()
  const admin = await t.mint({ role: 'admin', name: 'Admin' })
  const create = (body: unknown) => t.req('/api/access/tokens', { method: 'POST', token: admin, body })

  // Cenário: "Criar com papel"
  const r = await create({ name: 'Coach Ana · celular', role: 'validador', expiresInDays: 30 })
  assert.equal(r.status, 201)
  const made = await r.json()
  assert.match(made.token, /^nxtag_[a-z2-7]{8}_/)
  assert.equal(made.record.role, 'validador')
  assert.equal(made.record.createdBy, 'Admin')
  assert.ok(made.record.expiresAt)
  assert.ok(t.auditLog().some((e) => e.action === 'access.create' && e.ok && e.target === made.record.id))

  // Cenário: "Segredo mostrado uma vez" — a lista só tem o começo
  const list = (await (await t.req('/api/access/tokens', { token: admin })).json()) as TokenRecord[]
  const raw = JSON.stringify(list)
  assert.ok(!raw.includes(made.token), 'a lista nunca mostra o token')
  assert.ok(!/"hash"|"salt"/.test(raw))
  assert.equal(list.find((x) => x.id === made.record.id)?.hint, `nxtag_${made.record.id}`)

  // Cenário: "Avulso nunca recebe deploy nem acessos, nem pela API"
  const before = t.access.store.list().length
  for (const caps of [['ver', 'deploy'], ['acessos:gerenciar'], ['lab:script', 'deploy']]) {
    const x = await create({ name: 'avulso', capabilities: caps })
    assert.equal(x.status, 400, caps.join(','))
    assert.match((await x.json()).error, /só no papel admin/)
  }
  // "criar acesso" só com pelo menos uma capacidade além de "ver"
  for (const caps of [[], ['ver']]) assert.equal((await create({ name: 'avulso', capabilities: caps })).status, 400)
  assert.equal(t.access.store.list().length, before, 'nenhum token criado')
  assert.ok(t.auditLog().some((e) => e.action === 'access.create' && !e.ok))

  const av = await (await create({ name: 'avulso ok', capabilities: ['lab:script'] })).json()
  assert.equal(av.record.role, undefined)
  assert.deepEqual(av.record.capabilities, ['ver', 'lab:script'], '"ver" vem sempre')
  const me = await (await t.req('/api/access/me', { token: av.token, ip: '100.64.0.9' })).json()
  assert.deepEqual(me.principal.caps, ['ver', 'lab:script'])
  assert.equal(me.principal.role, null)

  // papel desconhecido, sem nome
  assert.equal((await create({ name: 'x', role: 'chefe' })).status, 400)
  assert.equal((await create({ role: 'leitura' })).status, 400)
})

test('QR de uso único: troca o código pelo token uma vez e vence em 10 minutos', async () => {
  let now = new Date('2026-10-31T12:00:00Z')
  const t = await boot({ now: () => now })
  const admin = await t.mint({ role: 'admin', name: 'Admin' })
  const made = await (await t.req('/api/access/tokens', { method: 'POST', token: admin, body: { name: 'Celular', role: 'validador' } })).json()
  assert.ok(made.qr.code)
  assert.equal(Date.parse(made.qr.expiresAt) - now.getTime(), 10 * 60_000)
  assert.ok(!made.qr.code.includes(made.token), 'o código não é o token')

  // rota pública: o celular ainda não tem acesso nenhum (e chega pelo proxy)
  const redeem = (code: string) => t.req('/api/access/qr/redeem', { method: 'POST', ip: '127.0.0.1', headers: { 'x-forwarded-for': '100.64.0.9' }, body: { code } })
  const first = await redeem(made.qr.code)
  assert.equal(first.status, 200)
  const got = await first.json()
  assert.equal(got.token, made.token)
  assert.equal(got.name, 'Celular')
  // o token do QR entra
  assert.equal((await t.req('/api/access/login', { method: 'POST', token: got.token, ip: '100.64.0.9' })).status, 200)

  // Cenário: "QR já usado ou vencido"
  const again = await redeem(made.qr.code)
  assert.equal(again.status, 410)
  const ab = await again.json()
  assert.equal(ab.code, 'qr_used')
  assert.match(ab.error, /não vale mais.*Peça outro ao admin/)

  // QR gerado depois para um token já existente (acessos:gerenciar), que vence
  const qr = await t.req('/api/access/qr', { method: 'POST', token: admin, body: { token: made.token } })
  assert.equal(qr.status, 201)
  const { code } = await qr.json()
  now = new Date(now.getTime() + 10 * 60_000 + 1000)
  const late = await redeem(code)
  assert.equal(late.status, 410)
  assert.equal((await late.json()).code, 'qr_expired')
  assert.equal((await redeem('inventado')).status, 410)
  // o token copiado continua valendo
  assert.equal((await t.req('/api/example', { token: made.token, ip: '100.64.0.9' })).status, 200)

  // gerar QR exige acessos:gerenciar e um token que valha
  const leitura = await t.mint({ role: 'leitura' })
  assert.equal((await t.req('/api/access/qr', { method: 'POST', token: leitura, body: { token: made.token } })).status, 403)
  assert.equal((await t.req('/api/access/qr', { method: 'POST', token: admin, body: { token: 'nxtag_zzzzzzzz_' + 'a'.repeat(43) } })).status, 400)

  const log = t.auditLog()
  assert.ok(log.some((e) => e.action === 'access.qr.redeem' && e.ok))
  assert.ok(log.some((e) => e.action === 'access.qr.redeem' && !e.ok && e.detail?.reason === 'used'))
})

test('auditoria: entrar, filtros (negados, acessos) e só para admin', async () => {
  const t = await boot()
  const admin = await t.mint({ role: 'admin', name: 'Admin' })
  const leitura = await t.mint({ role: 'leitura', name: 'Leitor' })

  // Cenário: "O que entra na auditoria" — entrar
  const login = await t.req('/api/access/login', { method: 'POST', token: leitura, ip: '100.64.0.9', headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' } })
  assert.equal(login.status, 200)
  const lb = await login.json()
  assert.equal(lb.principal.name, 'Leitor')
  assert.equal(lb.principal.device, 'iPhone')
  assert.ok(lb.capabilities.find((c: { id: string }) => c.id === 'deploy').roleOnly)
  await t.req('/api/example', { method: 'POST', token: leitura })

  const all = (await (await t.req('/api/access/audit', { token: admin })).json()) as AuditEntry[]
  assert.ok(all.some((e) => e.action === 'access.login' && e.name === 'Leitor' && e.from?.device === 'iPhone'))
  assert.ok(Date.parse(all[0].at) >= Date.parse(all[all.length - 1].at), 'da mais nova para a mais velha')
  const denied = (await (await t.req('/api/access/audit?filter=denied', { token: admin })).json()) as AuditEntry[]
  assert.ok(denied.length && denied.every((e) => !e.ok))
  const acc = (await (await t.req('/api/access/audit?filter=access', { token: admin })).json()) as AuditEntry[]
  assert.ok(acc.length && acc.every((e) => e.action.startsWith('access.')))
  assert.equal((await t.req('/api/access/audit', { token: leitura })).status, 403)
})

test('chamada em processo vale como operador (sem auditoria); o token do assistente é operador, nunca admin', async () => {
  const t = await boot({ loopbackRole: null })
  // sem socket = app.request de uma feature para outra
  assert.equal((await t.app.request('/api/example', { method: 'POST' })).status, 201)
  assert.ok(!t.auditLog().some((e) => e.action === 'POST /api/example'), 'chamada interna não duplica a auditoria')

  const op = t.access.operatorToken
  const me = await (await t.req('/api/access/me', { token: op, ip: '100.64.0.9' })).json()
  assert.equal(me.principal.name, 'assistente')
  assert.equal(me.principal.role, 'operador')
  assert.ok(!me.principal.caps.includes('deploy'))
  assert.equal((await t.req('/api/access/tokens', { token: op })).status, 403)
  // o token do assistente muda a cada boot
  assert.notEqual(op, createAccess({ dataDir: t.dataDir }).operatorToken)
})

// Cenário: "Primeiro admin pela linha de comando"
test('CLI: cria o primeiro admin (token impresso uma vez), lista e revoga; o login funciona com ele', async () => {
  const t = await boot({ loopbackRole: null })
  const out: string[] = []
  const err: string[] = []
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }

  assert.equal(await runCli(['create', '--role', 'admin', '--name', 'Gregio · notebook'], t.dataDir, io), 0)
  const token = out.find((l) => /^nxtag_[a-z2-7]{8}_[\w-]{43}$/.test(l))
  assert.ok(token, out.join('\n'))
  assert.equal(out.filter((l) => l.includes(token)).length, 1, 'o token aparece uma única vez')
  assert.ok(out.some((l) => /aparece só esta vez/.test(l)))

  // o servidor (outro store sobre o mesmo arquivo) relê e aceita
  const login = await t.req('/api/access/login', { method: 'POST', token, ip: '100.64.0.9' })
  assert.equal(login.status, 200)
  assert.equal((await login.json()).principal.role, 'admin')
  assert.equal((await t.req('/api/access/tokens', { token, ip: '100.64.0.9' })).status, 200)

  out.length = 0
  assert.equal(await runCli(['list'], t.dataDir, io), 0)
  assert.equal(out.length, 1)
  assert.ok(!out[0].includes(token), 'list nunca mostra o token')
  const id = token.split('_')[1]

  assert.equal(await runCli(['create', '--cap', 'deploy', '--name', 'x'], t.dataDir, io), 1)
  assert.match(err.at(-1)!, /só no papel admin/)
  assert.equal(await runCli(['create', '--role', 'admin'], t.dataDir, io), 1)
  assert.equal(await runCli(['bogus'], t.dataDir, io), 2)

  assert.equal(await runCli(['revoke', id], t.dataDir, io), 0)
  assert.equal((await t.req('/api/access/tokens', { token, ip: '100.64.0.9' })).status, 401)
  assert.equal(await runCli(['revoke', 'naoexiste'], t.dataDir, io), 1)
  assert.ok(t.auditLog().some((e) => e.action === 'access.create' && e.principalId === 'cli'))
})
