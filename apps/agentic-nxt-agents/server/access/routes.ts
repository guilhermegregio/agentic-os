// Feature Acessos: quem está usando, tokens (só admin) e auditoria.
//
//   GET    /api/access/me               principal + capacidades (qualquer acesso válido)
//   POST   /api/access/login            "entrar": confere o token do header e audita
//   GET    /api/access/tokens           lista (sem segredo)                    acessos:gerenciar
//   POST   /api/access/tokens           cria; o segredo e o QR voltam só aqui  acessos:gerenciar
//   DELETE /api/access/tokens/:id       revoga (vale no próximo pedido)        acessos:gerenciar
//   POST   /api/access/qr               QR de uso único para um token          acessos:gerenciar
//   POST   /api/access/qr/redeem        troca o código do QR pelo token, uma vez (público)
//   GET    /api/access/audit?filter=&limit=  auditoria                        acessos:gerenciar
import type { Context, Hono } from 'hono'
import { AccessError, parseToken, type TokenRecord } from '@agentic-os/access'
import type { AppContext } from '../boot/context.js'
import { accessOf, need, open, QR_TTL_MS, type AppAccess, type AppPrincipal } from './access.js'
import { CAPS } from './caps.js'

/** As escritas daqui gravam a própria linha na auditoria (`access.*`). */
const NO_AUTO_AUDIT = { audit: false }

const body = async <T>(c: Context): Promise<T> => (await c.req.json().catch(() => ({}))) as T

export function meOf(p: AppPrincipal) {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    via: p.via,
    caps: p.caps,
    device: p.from.device ?? null,
    ip: p.from.ip ?? null,
    expiresAt: p.record?.expiresAt ?? null,
  }
}

const catalog = () => ({
  capabilities: CAPS.caps.map((id) => ({ id, describe: CAPS.describe(id), roleOnly: CAPS.roleOnly.includes(id), baseline: CAPS.baseline.includes(id) })),
  roles: CAPS.roles.map((id) => ({ id, caps: CAPS.capsOf(id) })),
})

/** Validade: `expiresAt` (ISO) ou `expiresInDays` (número > 0). */
function expiryOf(b: { expiresAt?: string; expiresInDays?: number }): string | undefined {
  if (b.expiresAt) return b.expiresAt
  if (b.expiresInDays === undefined || b.expiresInDays === null) return undefined
  const days = Number(b.expiresInDays)
  if (!Number.isFinite(days) || days <= 0) throw new AccessError('invalid_input', 'Validade inválida: use um número de dias maior que zero.')
  return new Date(Date.now() + days * 86_400_000).toISOString()
}

const qrFor = (a: AppAccess, token: string, rec: TokenRecord) => {
  const { code, expiresAt } = a.codes.issue({ token, tokenId: rec.id, name: rec.name })
  return { code, expiresAt, ttlMs: QR_TTL_MS }
}

const isPublish = (action: string, detail?: Record<string, unknown>) => /publish|deploy/.test(action) || detail?.cap === 'deploy' || detail?.missing === 'deploy'

export function register(app: Hono, ctx: AppContext): void {
  // sem acesso instalado (servidor montado à mão, como o do e2e) não há o que expor
  if (!ctx.access) return
  const a = ctx.access
  const who = (c: Context) => accessOf(c)?.mw.principal(c)

  app.get('/api/access/me', open('auth'), (c) => c.json({ principal: meOf(who(c)!), ...catalog() }))

  app.post('/api/access/login', open('auth'), (c) => {
    const p = who(c)!
    a.mw.audit(c, 'access.login', { target: p.id, detail: { via: p.via } })
    return c.json({ principal: meOf(p), ...catalog() })
  })

  app.get('/api/access/tokens', need('acessos:gerenciar'), (c) => c.json(a.store.list()))

  app.post('/api/access/tokens', need('acessos:gerenciar', NO_AUTO_AUDIT), async (c) => {
    const b = await body<{ name?: string; role?: string; capabilities?: string[]; expiresAt?: string; expiresInDays?: number }>(c)
    const p = who(c)!
    try {
      const { token, record } = await a.store.create({
        name: String(b.name ?? ''),
        ...(b.role ? { role: b.role } : {}),
        ...(Array.isArray(b.capabilities) ? { capabilities: b.capabilities } : {}),
        ...(expiryOf(b) ? { expiresAt: expiryOf(b) } : {}),
        createdBy: p.name,
      })
      a.mw.audit(c, 'access.create', { target: record.id, detail: { name: record.name, role: record.role ?? null, capabilities: record.capabilities, expiresAt: record.expiresAt ?? null } })
      return c.json({ token, record, qr: qrFor(a, token, record) }, 201)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      a.mw.audit(c, 'access.create', { ok: false, detail: { error: msg, role: b.role ?? null, capabilities: b.capabilities ?? null } })
      if (e instanceof AccessError) return c.json({ error: msg, code: e.code }, 400)
      throw e
    }
  })

  app.delete('/api/access/tokens/:id', need('acessos:gerenciar', NO_AUTO_AUDIT), async (c) => {
    const id = c.req.param('id')
    const rec = await a.store.revoke(id, { by: who(c)!.name })
    if (!rec) {
      a.mw.audit(c, 'access.revoke', { target: id, ok: false, detail: { error: 'não encontrado' } })
      return c.json({ error: `acesso ${id} não encontrado` }, 404)
    }
    a.mw.audit(c, 'access.revoke', { target: id, detail: { name: rec.name } })
    return c.json(rec)
  })

  app.post('/api/access/qr', need('acessos:gerenciar', NO_AUTO_AUDIT), async (c) => {
    const { token } = await body<{ token?: string }>(c)
    const parsed = parseToken(token)
    const rec = parsed ? a.store.get(parsed.id) : null
    const valid = rec && !rec.revokedAt && (!rec.expiresAt || Date.parse(rec.expiresAt) > Date.now())
    if (!parsed || !rec || !valid) {
      a.mw.audit(c, 'access.qr', { target: parsed?.id ?? null, ok: false, detail: { error: rec ? 'revogado ou vencido' : 'token desconhecido' } })
      return c.json({ error: rec ? 'Este acesso foi revogado ou venceu: não dá para gerar QR.' : 'Token inválido. Confira se copiou o token inteiro.' }, 400)
    }
    a.mw.audit(c, 'access.qr', { target: rec.id, detail: { name: rec.name } })
    return c.json(qrFor(a, token!.trim(), rec), 201)
  })

  app.post('/api/access/qr/redeem', open('public'), async (c) => {
    const { code } = await body<{ code?: string }>(c)
    const r = code ? a.codes.redeem(String(code)) : ({ ok: false, reason: 'unknown' } as const)
    if (!r.ok) {
      a.mw.audit(c, 'access.qr.redeem', { ok: false, detail: { reason: r.reason } })
      return c.json({ error: 'Este QR não vale mais: ele é de uso único e vence 10 minutos depois de criado. Peça outro ao admin.', code: `qr_${r.reason}` }, 410)
    }
    a.mw.audit(c, 'access.qr.redeem', { target: r.value.tokenId, detail: { name: r.value.name } })
    return c.json({ token: r.value.token, name: r.value.name })
  })

  app.get('/api/access/audit', need('acessos:gerenciar'), (c) => {
    const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 200) || 200, 1), 2000)
    const filter = c.req.query('filter') ?? 'all'
    const keep = (e: { action: string; ok: boolean; detail?: Record<string, unknown> }) =>
      filter === 'denied' ? !e.ok : filter === 'access' ? e.action.startsWith('access.') : filter === 'publish' ? isPublish(e.action, e.detail) : true
    const entries = filter === 'all' ? a.audit.tail(limit) : a.audit.tail(10_000).filter(keep).slice(-limit)
    return c.json(entries.reverse())
  })
}
