import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { Context, Hono, MiddlewareHandler } from 'hono'
import {
  accessMiddleware,
  createAudit,
  createOneTimeCodes,
  createTokenStore,
  safeEqual,
  type AccessMiddleware,
  type Audit,
  type OneTimeCodes,
  type Principal,
  type TokenStore,
} from '@agentic-os/access'
import { APP_NAME, CAPS, TOKEN_PREFIX, type Cap, type Role } from './caps.js'

/**
 * Acesso do app: store de tokens em `DATA_DIR/access/tokens.json`, auditoria em
 * `DATA_DIR/access/audit.jsonl`, o middleware do `@agentic-os/access` e o `need(cap)`
 * que cada rota declara.
 *
 * Principais além dos do pacote (token do store, `env` = `NXTAG_TOKEN`, loopback):
 * - **interno** — chamada em processo (`app.request` de uma feature para outra, sem
 *   socket): vale como operador e não entra na auditoria (quem pediu já foi conferido
 *   na rota de fora);
 * - **assistente** — o Claude do trabalho, que chama a API por HTTP com um token só em
 *   memória (`operatorToken`): vale como operador, nunca admin.
 */

export const QR_TTL_MS = 10 * 60_000

/** O que um QR de uso único carrega: o token (só em memória) e de quem é. */
export interface QrValue {
  token: string
  tokenId: string
  name: string
}

export type AppPrincipal = Principal<Cap, Role>

export interface AppAccess {
  store: TokenStore
  audit: Audit
  mw: AccessMiddleware<Cap, Role>
  codes: OneTimeCodes<QrValue>
  /** Token do assistente (operador), só em memória; muda a cada boot. */
  operatorToken: string
  loopbackRole: Role | null
  /** Instala o middleware em `/api/*` (antes das rotas). */
  install(app: Hono): void
}

export interface CreateAccessOptions {
  dataDir: string
  /** Default `operador`; `null` = loopback também precisa de token. */
  loopbackRole?: Role | null
  /** `NXTAG_TOKEN` (legado): vale como admin, identificado como `env`. */
  envToken?: string
  remoteAddress?: (c: Context) => string | undefined
  now?: () => Date
}

export const accessPaths = (dataDir: string) => ({
  dir: join(dataDir, 'access'),
  tokens: join(dataDir, 'access', 'tokens.json'),
  audit: join(dataDir, 'access', 'audit.jsonl'),
})

export const INTERNAL_ID = 'internal'
export const OPERATOR_ID = 'operator'

const operadorCaps = () => CAPS.capsOf('operador')

/** O pedido veio por socket (`@hono/node-server` põe `env.incoming`)? Sem isso, é `app.request` em processo. */
const hasSocket = (c: Context) => !!(c.env as { incoming?: unknown } | undefined)?.incoming

const getVar = <T>(c: Context, key: string) => (c as unknown as { get(k: string): unknown }).get(key) as T | undefined
const setVar = (c: Context, key: string, value: unknown) => (c as unknown as { set(k: string, v: unknown): void }).set(key, value)

export const accessOf = (c: Context) => getVar<AppAccess>(c, 'access')

/** Tokens que valem agora (não revogados nem vencidos). */
export function activeTokens(store: TokenStore, now = new Date()): number {
  return store.list().filter((t) => !t.revokedAt && (!t.expiresAt || Date.parse(t.expiresAt) > now.getTime())).length
}

export function createAccess(opts: CreateAccessOptions): AppAccess {
  const paths = accessPaths(opts.dataDir)
  const store = createTokenStore({ file: paths.tokens, prefix: TOKEN_PREFIX, capabilities: CAPS, ...(opts.now ? { now: opts.now } : {}) })
  const audit = createAudit({ file: paths.audit, ...(opts.now ? { now: opts.now } : {}) })
  const loopbackRole = opts.loopbackRole === undefined ? 'operador' : opts.loopbackRole
  const mw = accessMiddleware<Cap, Role>({
    app: APP_NAME,
    store,
    capabilities: CAPS,
    loopbackRole,
    envToken: opts.envToken,
    audit,
    ...(opts.remoteAddress ? { remoteAddress: opts.remoteAddress } : {}),
  })
  // fora do formato `nxtag_<id>_<segredo>`: o store nunca o confunde com um token dele
  const operatorToken = `nxtag-operator-${randomBytes(24).toString('base64url')}`
  const codes = createOneTimeCodes<QrValue>({ ttlMs: QR_TTL_MS, ...(opts.now ? { now: () => opts.now!().getTime() } : {}) })

  const extra: MiddlewareHandler = async (c, next) => {
    setVar(c, 'access', access)
    if (!mw.principal(c)) {
      const given = c.req.header(`x-${APP_NAME}-token`) || c.req.query('token') || undefined
      if (given && safeEqual(given, operatorToken)) {
        setVar(c, 'accessDenial', undefined)
        setVar(c, 'principal', { id: OPERATOR_ID, name: 'assistente', role: 'operador', caps: operadorCaps(), via: 'token', from: {} } satisfies AppPrincipal)
      } else if (!given && !hasSocket(c)) {
        setVar(c, 'principal', { id: INTERNAL_ID, name: 'interno', role: 'operador', caps: operadorCaps(), via: 'loopback', from: {} } satisfies AppPrincipal)
      }
    }
    await next()
  }

  const access: AppAccess = {
    store,
    audit,
    mw,
    codes,
    operatorToken,
    loopbackRole,
    install(app) {
      app.use('/api/*', mw as unknown as MiddlewareHandler, extra)
    },
  }
  return access
}

// --- capacidade por rota ---

const CAP_TAG = Symbol.for('agentic-nxt-agents.cap')

/** Capacidade fixa ou decidida pelo pedido (ex.: o runner escolhido no corpo). */
export type CapSpec = Cap | ((c: Context) => Cap | Promise<Cap>)

const tag = <T extends MiddlewareHandler>(h: T, value: string): T => Object.assign(h, { [CAP_TAG]: value })

const auditWrite = (c: Context, a: AppAccess, p: AppPrincipal | undefined, detail: Record<string, unknown>, ok: boolean) => {
  if (c.req.method === 'GET' || p?.id === INTERNAL_ID) return
  a.mw.audit(c, `${c.req.method} ${c.req.path}`, { ok, detail })
}

/**
 * Middleware da rota: 401 sem acesso, 403 sem a capacidade (pt-BR, auditado) e, numa
 * escrita, a auditoria do resultado. Sem o acesso instalado (feature montada sozinha,
 * nos testes de unidade) não faz nada.
 */
export function need(spec: CapSpec, opts: { audit?: boolean } = {}): MiddlewareHandler {
  const h: MiddlewareHandler = async (c, next) => {
    const a = accessOf(c)
    if (!a) return next()
    const cap = typeof spec === 'function' ? await spec(c) : spec
    const p = a.mw.principal(c)
    if (!p) {
      // sem token nenhum o pacote não audita (ruído de tela aberta); escrita sem acesso entra
      if (!getVar(c, 'accessDenial')) auditWrite(c, a, p, { status: 401, reason: 'missing', cap }, false)
      return a.mw.unauthorized(c)
    }
    if (!p.caps.includes(cap)) return a.mw.forbidden(c, cap)
    await next()
    if (opts.audit !== false) auditWrite(c, a, p, { cap, status: c.res.status }, c.res.status < 400)
  }
  return tag(h, typeof spec === 'function' ? 'dinâmica' : spec)
}

/** Rota sem capacidade: `public` (ninguém precisa de acesso — ex.: trocar o QR) ou `auth` (qualquer acesso válido). */
export function open(kind: 'public' | 'auth'): MiddlewareHandler {
  const h: MiddlewareHandler = async (c, next) => {
    const a = accessOf(c)
    if (a && kind === 'auth' && !a.mw.principal(c)) return a.mw.unauthorized(c)
    await next()
  }
  return tag(h, kind)
}

/** `METHOD path` de toda rota registrada que não declarou capacidade (`need`) nem `open`. */
export function routesWithoutCap(app: Hono): string[] {
  const seen = new Map<string, boolean>()
  for (const r of app.routes) {
    if (r.method === 'ALL') continue // app.use
    const k = `${r.method} ${r.path}`
    seen.set(k, (seen.get(k) ?? false) || CAP_TAG in (r.handler as object))
  }
  return [...seen].filter(([, ok]) => !ok).map(([k]) => k)
}

/** Capacidade declarada de cada rota (para o teste e para inspeção). */
export function routeCaps(app: Hono): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const r of app.routes) {
    if (r.method === 'ALL') continue
    const v = (r.handler as unknown as Record<symbol, string | undefined>)[CAP_TAG]
    if (v) (out[`${r.method} ${r.path}`] ??= []).push(v)
  }
  return out
}
