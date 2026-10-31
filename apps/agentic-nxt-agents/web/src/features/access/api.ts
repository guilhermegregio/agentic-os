// Acessos sobre `/api/access/*` (T02). O server fala em `TokenRecord`/linhas de auditoria
// cruas; aqui elas viram o formato das telas (`AccessToken`, `AuditEntry`). No mock, os
// dados de exemplo já vêm nesse formato.
import type { Principal } from '~/components/access'
import { CAP_LABEL, isCapability, isRole, ROLE_CAPS, ROLE_META, type Capability } from '~/lib/access'
import { ApiError, isMock, post, request, TOKEN_HEADER } from '~/lib/http'
import { audit, createMock, loginMock, redeemMock, revokeMock, tokens } from './mock'
import type { AccessToken, AuditEntry, CreatedToken, LoginResult, NewToken } from './types'

// --- formato do server -------------------------------------------------------

type ClientInfo = { ip?: string; device?: string }

type TokenRecord = {
  id: string
  name: string
  hint: string
  role?: string
  capabilities: string[]
  createdAt: string
  createdBy?: string
  expiresAt?: string
  lastUsedAt?: string
  lastSeenFrom?: ClientInfo
  revokedAt?: string
  revokedBy?: string
}

type ServerAudit = {
  at: string
  principalId: string | null
  name: string | null
  role?: string | null
  action: string
  target?: string | null
  from?: ClientInfo | null
  ok: boolean
  detail?: Record<string, unknown>
}

const kindOfDevice = (device = ''): 'celular' | 'computador' | 'tablet' => {
  const d = device.toLowerCase()
  if (/ipad|tablet|tab\b/.test(d)) return 'tablet'
  if (/iphone|android|pixel|moto|galaxy|celular|mobile|phone/.test(d)) return 'celular'
  return 'computador'
}

export function toToken(r: TokenRecord): AccessToken {
  const role = isRole(r.role) ? r.role : null
  return {
    id: r.id,
    name: r.name,
    role,
    caps: role ? ROLE_CAPS[role] : r.capabilities.filter(isCapability),
    createdAt: r.createdAt,
    createdBy: r.createdBy ?? '—',
    ...(r.expiresAt ? { expiresAt: r.expiresAt } : {}),
    ...(r.revokedAt ? { revokedAt: r.revokedAt, revokedBy: r.revokedBy ?? '—' } : {}),
    ...(r.lastUsedAt ? { lastUsedAt: r.lastUsedAt } : {}),
    ...(r.lastSeenFrom && (r.lastSeenFrom.device || r.lastSeenFrom.ip)
      ? { lastFrom: { device: r.lastSeenFrom.device ?? 'aparelho', ip: r.lastSeenFrom.ip ?? '—', kind: kindOfDevice(r.lastSeenFrom.device) } }
      : {}),
    prefix: r.hint,
  }
}

const str = (x: unknown) => (typeof x === 'string' ? x : x == null ? '' : String(x))

const QR_REASON: Record<string, string> = { used: 'já usado', expired: 'vencido (mais de 10 minutos)', unknown: 'desconhecido' }
const DENY_REASON: Record<string, string> = { invalid: 'token inválido', revoked: 'acesso revogado', expired: 'acesso vencido', missing: 'sem token' }

const isPublishAction = (action: string, d: Record<string, unknown>) => /publish|deploy/.test(action) || d.cap === 'deploy' || d.missing === 'deploy'

/** Uma linha crua da auditoria → "o que aconteceu", em linguagem simples. */
export function toAudit(e: ServerAudit, i: number): AuditEntry {
  const d = e.detail ?? {}
  const base = {
    id: `${e.at}-${i}`,
    at: e.at,
    who: e.principalId === 'loopback' ? 'esta máquina (loopback)' : (e.name ?? 'sem acesso'),
    role: isRole(e.role) ? e.role : null,
    from: { device: e.from?.device ?? '—', ip: e.from?.ip ?? '—' },
    ...(e.target ? { target: e.target } : {}),
  }
  const name = `“${str(d.name) || str(e.target)}”`
  const at = (kind: AuditEntry['kind'], what: string, publish = false): AuditEntry => ({ ...base, kind, what, ...(publish ? { publish } : {}) })

  switch (e.action) {
    case 'access.login':
      return at('entrar', e.ok ? 'entrou pelo token' : 'tentou entrar — recusado')
    case 'access.qr.redeem':
      return e.ok ? at('entrar', `entrou pelo QR (${name})`) : at('negado', `QR recusado — ${QR_REASON[str(d.reason)] ?? str(d.reason)}`)
    case 'access.create': {
      if (!e.ok) return at('negado', `tentou criar um acesso — recusado: ${str(d.error)}`)
      const caps = Array.isArray(d.capabilities) ? d.capabilities.length : 0
      const kind = isRole(d.role) ? ROLE_META[d.role].label.toLowerCase() : `avulso, ${caps} capacidades`
      const until = d.expiresAt ? `, vence ${new Date(str(d.expiresAt)).toLocaleDateString('pt-BR')}` : ', sem validade'
      return at('acessos', `criou o acesso ${name} (${kind}${until})`)
    }
    case 'access.revoke':
      return e.ok ? at('acessos', `revogou o acesso ${name}`) : at('negado', `tentou revogar ${str(e.target)} — ${str(d.error)}`)
    case 'access.qr':
      return e.ok ? at('acessos', `gerou um QR de entrada para ${name}`) : at('negado', `tentou gerar QR — ${str(d.error)}`)
  }

  const [method = '', path = e.action] = e.action.split(' ')
  const publish = isPublishAction(e.action, d)
  if (!e.ok) {
    const status = Number(d.status)
    if (status === 403 && isCapability(d.missing)) return at('negado', `${method} ${path} — negado (seu acesso não permite ${CAP_LABEL[d.missing as Capability]})`, publish)
    if (status === 401) return at('negado', `${method} ${path} — sem acesso válido (${DENY_REASON[str(d.reason)] ?? str(d.reason)})`, publish)
    return at('negado', `${method} ${path} — recusado (${status || 'erro'})`, publish)
  }
  if (publish) return at('publicar', `${method} ${path}`, true)
  if (path.startsWith('/api/lab') || path.includes('/feedback')) return at('gerar', `${method} ${path}`)
  if (path.startsWith('/api/works')) return at('trabalho', `${method} ${path}`)
  return at('outro', `${method} ${path}`)
}

const newestFirst = (a: AccessToken, b: AccessToken) => Date.parse(b.createdAt) - Date.parse(a.createdAt)

// --- chamadas ---------------------------------------------------------------

export async function listTokens(): Promise<AccessToken[]> {
  if (isMock()) return request<AccessToken[]>('/api/access/tokens', () => tokens)
  const rs = await request<TokenRecord[]>('/api/access/tokens', () => [])
  return rs.map(toToken).sort(newestFirst)
}

export async function createToken(input: NewToken): Promise<CreatedToken> {
  if (isMock()) return post<CreatedToken>('/api/access/tokens', input, () => createMock(input))
  const body = {
    name: input.name,
    ...(input.role ? { role: input.role } : { capabilities: input.caps }),
    ...(input.expiresInDays ? { expiresInDays: input.expiresInDays } : {}),
  }
  const r = await post<{ token: string; record: TokenRecord; qr: { code: string; expiresAt: string } }>('/api/access/tokens', body, () => {
    throw new Error('sem mock')
  })
  return { token: toToken(r.record), secret: r.token, url: `${window.location.origin}/entrar#qr=${encodeURIComponent(r.qr.code)}`, qrExpiresAt: r.qr.expiresAt }
}

export async function revokeToken(id: string): Promise<AccessToken> {
  if (isMock()) return post<AccessToken>(`/api/access/tokens/${id}/revoke`, {}, () => revokeMock(id))
  const r = await request<TokenRecord>(`/api/access/tokens/${encodeURIComponent(id)}`, () => ({}) as TokenRecord, { method: 'DELETE' })
  return toToken(r)
}

export async function listAudit(): Promise<AuditEntry[]> {
  if (isMock()) return request<AuditEntry[]>('/api/access/audit', () => audit)
  const rs = await request<ServerAudit[]>('/api/access/audit?limit=500', () => [])
  return rs.map(toAudit)
}

const LOGIN_FAIL = { revoked: 'revogado', expired: 'expirado' } as const

/**
 * Entrar com um token colado: o próprio token vai no header (não o do aparelho) e o
 * server responde quem é, ou 401 com o motivo (inválido, revogado — por quem e quando —,
 * vencido). Quem chama guarda o token (`signIn`).
 */
export async function login(secret: string): Promise<LoginResult> {
  const token = secret.trim()
  if (isMock()) return post<LoginResult>('/api/access/login', {}, () => loginMock(token))
  if (!token) return { ok: false, reason: 'invalido', detail: 'Cole o token inteiro: ele começa com nxtag_.' }
  try {
    const r = await request<{ principal: Principal }>('/api/access/login', () => ({}) as { principal: Principal }, {
      method: 'POST',
      body: '{}',
      headers: { [TOKEN_HEADER]: token },
    })
    return { ok: true, token, principal: r.principal }
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      const code = str(e.body?.code) as keyof typeof LOGIN_FAIL
      return { ok: false, reason: LOGIN_FAIL[code] ?? 'invalido', detail: e.message }
    }
    throw e
  }
}

const QR_GONE = 'Este QR não vale mais: ele é de uso único e vence 10 minutos depois de criado. Peça outro ao admin.'

/** QR: troca o código de uso único (do `#` do link) pelo token, e entra com ele. */
export async function redeemQr(code: string): Promise<LoginResult> {
  if (isMock()) {
    const r = redeemMock(code)
    return r ? login(r.token) : { ok: false, reason: 'qr', detail: QR_GONE }
  }
  try {
    const r = await post<{ token: string; name: string }>('/api/access/qr/redeem', { code }, () => ({ token: '', name: '' }))
    return login(r.token)
  } catch (e) {
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) return { ok: false, reason: 'qr', detail: e.message || QR_GONE }
    throw e
  }
}
