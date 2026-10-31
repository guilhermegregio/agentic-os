import type { Context, MiddlewareHandler } from 'hono'
import type { Audit } from './audit.js'
import type { Capabilities } from './capabilities.js'
import type { ClientInfo, TokenRecord, TokenStore } from './store.js'
import { safeEqual } from './token.js'

/** Quem está fazendo o pedido. */
export interface Principal<C extends string = string, R extends string = string> {
  /** Id do token, `loopback` ou `env`. */
  id: string
  name: string
  role: R | null
  caps: C[]
  via: 'token' | 'loopback' | 'env'
  from: ClientInfo
  /** Record do token (só quando `via: 'token'`). */
  record?: TokenRecord
}

/** Por que não há principal: sem token (fora do loopback) ou token que não vale. */
export interface AccessDenial {
  reason: 'missing' | 'invalid' | 'revoked' | 'expired'
  record?: TokenRecord
}

export type AccessEnv<C extends string = string, R extends string = string> = {
  Variables: { principal?: Principal<C, R>; accessDenial?: AccessDenial }
}

export interface AccessMiddlewareOptions<C extends string, R extends string> {
  /** Nome curto do app: o token vem em `x-<app>-token` ou `?token=`. */
  app: string
  store: TokenStore
  capabilities: Capabilities<C, R>
  /** Papel de quem chega por loopback de verdade sem token; `null` = loopback também precisa de token. */
  loopbackRole: R | null
  /** Token fixo do ambiente (legado). Vale como admin: todas as capacidades. */
  envToken?: string
  /** Papel exibido para o token do ambiente (default `admin`, se existir). */
  envRole?: R
  /** Se dado, toda recusa (401 com token apresentado, e todo 403) entra na auditoria. */
  audit?: Audit
  /** Também auditar 401 de pedido sem token nenhum (default `false`: evita ruído de tela aberta). */
  auditMissing?: boolean
  /** IP do socket (default: `c.env.incoming.socket.remoteAddress`, do `@hono/node-server`). */
  remoteAddress?: (c: Context) => string | undefined
}

export interface AccessMiddleware<C extends string, R extends string> extends MiddlewareHandler<AccessEnv<C, R>> {
  /** 401 sem principal; 403 se falta a capacidade. Mensagens em pt-BR. */
  requireCap(cap: C): MiddlewareHandler<AccessEnv<C, R>>
  /** 401 sem principal (qualquer acesso válido serve). */
  requireAuth(): MiddlewareHandler<AccessEnv<C, R>>
  principal(c: Context): Principal<C, R> | undefined
  can(c: Context, cap: C): boolean
  /** Grava na auditoria em nome do principal do pedido (no-op sem `audit`). */
  audit(c: Context, action: string, opts?: { target?: string | null; ok?: boolean; detail?: Record<string, unknown> }): void
  /** Resposta 401 com o motivo (útil fora de `requireCap`). */
  unauthorized(c: Context): Response
  /** Resposta 403 com a capacidade que falta. */
  forbidden(c: Context, cap: C): Response
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const PROXY_HEADERS = new Set(['x-forwarded-for', 'forwarded', 'x-real-ip'])

/** Há cabeçalho de proxy (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `Tailscale-User-*`)? */
export function hasProxyHeaders(headers: Headers): boolean {
  for (const name of headers.keys()) {
    const n = name.toLowerCase()
    if (PROXY_HEADERS.has(n) || n.startsWith('tailscale-user-')) return true
  }
  return false
}

/** Loopback de verdade: socket de 127.0.0.1/::1 **e** nenhum cabeçalho de proxy. */
export function isTrueLoopback(remoteAddress: string | undefined, headers: Headers): boolean {
  return !!remoteAddress && LOOPBACK.has(remoteAddress) && !hasProxyHeaders(headers)
}

/** Rótulo curto do aparelho a partir do User-Agent. */
export function deviceFromUserAgent(ua: string | undefined): string | undefined {
  if (!ua) return undefined
  if (/iPhone/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android' : 'Android (tablet)'
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Linux/i.test(ua)) return 'Linux'
  if (/curl|httpie|node|undici|python|go-http/i.test(ua)) return 'terminal'
  return undefined
}

const defaultRemote = (c: Context): string | undefined =>
  (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress

const fmtDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return iso
  }
}

/** Corpo do 401 por motivo. */
export function unauthorizedBody(d: AccessDenial): { error: string; code: string; [k: string]: unknown } {
  switch (d.reason) {
    case 'invalid':
      return { error: 'Token inválido. Confira se copiou o token inteiro.', code: 'invalid_token' }
    case 'revoked': {
      const r = d.record
      const by = r?.revokedBy ? ` por ${r.revokedBy}` : ''
      const when = r?.revokedAt ? ` em ${fmtDate(r.revokedAt)}` : ''
      return { error: `Acesso revogado${by}${when}. Peça um novo acesso ao admin.`, code: 'revoked', revokedBy: r?.revokedBy ?? null, revokedAt: r?.revokedAt ?? null }
    }
    case 'expired':
      return { error: 'Acesso vencido. Peça um novo acesso ao admin.', code: 'expired', expiresAt: d.record?.expiresAt ?? null }
    default:
      return { error: 'Entre com um token para continuar.', code: 'unauthenticated' }
  }
}

/**
 * Middleware Hono de acesso. Resolve o principal do pedido e o põe em
 * `c.get('principal')`; não recusa nada sozinho — quem recusa é `requireCap`/`requireAuth`.
 * Ordem: token do ambiente → token do store → loopback de verdade (sem token).
 * Um token presente que não vale **não** cai para o loopback.
 */
export function accessMiddleware<C extends string, R extends string>(opts: AccessMiddlewareOptions<C, R>): AccessMiddleware<C, R> {
  const { store, capabilities, loopbackRole, audit } = opts
  const header = `x-${opts.app}-token`
  const remote = opts.remoteAddress ?? defaultRemote
  const envToken = opts.envToken || undefined
  const envRole = opts.envRole ?? (capabilities.isRole('admin') ? ('admin' as R) : null)
  if (loopbackRole !== null && !capabilities.isRole(loopbackRole)) throw new Error(`accessMiddleware: loopbackRole desconhecido "${loopbackRole}"`)

  const clientOf = (c: Context): ClientInfo => {
    const ip = remote(c)
    const device = deviceFromUserAgent(c.req.header('user-agent'))
    return { ...(ip ? { ip } : {}), ...(device ? { device } : {}) }
  }

  const principalOf = (c: Context) => c.get('principal') as Principal<C, R> | undefined
  const denialOf = (c: Context): AccessDenial => (c.get('accessDenial') as AccessDenial | undefined) ?? { reason: 'missing' }

  const logDenied = (c: Context, status: 401 | 403, detail: Record<string, unknown>) => {
    if (!audit) return
    const p = principalOf(c)
    audit.log({
      principalId: p?.id ?? null,
      name: p?.name ?? null,
      role: p?.role ?? null,
      action: `${c.req.method} ${c.req.path}`,
      target: null,
      from: p?.from ?? clientOf(c),
      ok: false,
      detail: { status, ...detail },
    })
  }

  const unauthorized = (c: Context) => {
    const d = denialOf(c)
    if (d.reason !== 'missing' || opts.auditMissing) logDenied(c, 401, { reason: d.reason, ...(d.record ? { tokenId: d.record.id } : {}) })
    return c.json(unauthorizedBody(d), 401)
  }
  const forbidden = (c: Context, cap: C) => {
    logDenied(c, 403, { missing: cap })
    const p = principalOf(c)
    return c.json({ error: capabilities.deniedMessage(cap), code: 'forbidden', missing: cap, role: p?.role ?? null }, 403)
  }

  const mw: MiddlewareHandler<AccessEnv<C, R>> = async (c, next) => {
    const token = c.req.header(header) || c.req.query('token') || undefined
    const from = clientOf(c)
    if (token) {
      if (envToken && safeEqual(token, envToken)) {
        c.set('principal', { id: 'env', name: 'env', role: envRole, caps: [...capabilities.caps], via: 'env', from })
      } else {
        const r = await store.check(token, from)
        if (r.ok) {
          const rec = r.record
          const role = rec.role !== undefined && capabilities.isRole(rec.role) ? rec.role : null
          c.set('principal', { id: rec.id, name: rec.name, role, caps: capabilities.grantOf(rec), via: 'token', from, record: rec })
        } else c.set('accessDenial', r.reason === 'invalid' ? { reason: 'invalid' } : { reason: r.reason, record: r.record })
      }
    } else if (loopbackRole !== null && isTrueLoopback(remote(c), c.req.raw.headers)) {
      c.set('principal', { id: 'loopback', name: 'loopback', role: loopbackRole, caps: capabilities.capsOf(loopbackRole), via: 'loopback', from })
    }
    await next()
  }

  return Object.assign(mw, {
    requireCap: (cap: C): MiddlewareHandler<AccessEnv<C, R>> => async (c, next) => {
      const p = principalOf(c)
      if (!p) return unauthorized(c)
      if (!p.caps.includes(cap)) return forbidden(c, cap)
      await next()
    },
    requireAuth: (): MiddlewareHandler<AccessEnv<C, R>> => async (c, next) => {
      if (!principalOf(c)) return unauthorized(c)
      await next()
    },
    principal: principalOf,
    can: (c: Context, cap: C) => !!principalOf(c)?.caps.includes(cap),
    audit(c: Context, action: string, o?: { target?: string | null; ok?: boolean; detail?: Record<string, unknown> }) {
      if (!audit) return
      const p = principalOf(c)
      audit.log({
        principalId: p?.id ?? null,
        name: p?.name ?? null,
        role: p?.role ?? null,
        action,
        target: o?.target ?? null,
        from: p?.from ?? clientOf(c),
        ok: o?.ok ?? true,
        ...(o?.detail ? { detail: o.detail } : {}),
      })
    },
    unauthorized,
    forbidden,
  })
}
