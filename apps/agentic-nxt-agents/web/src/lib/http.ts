// Cliente das features. Cada `features/<x>/api.ts` chama `request(path, mockFn)`.
// O mock só responde quando pedido explicitamente: `VITE_MOCK=1` no build/dev ou
// `?mock=1` na URL (vale para a aba até `?mock=0`). Fora disso, 4xx/5xx, resposta
// não-JSON e rede caída viram `ApiError` com o `{ error }` do server — e um aviso
// global (`onApiError`) para o Shell mostrar mesmo que a feature não trate.
//
// Acesso (plano agentic-nxt-acesso-remoto): o token do aparelho fica em `localStorage`
// e vai no header `x-nxtag-token` em toda chamada a `/api/*` — inclusive as features que
// usam `fetch` direto (o `fetch` da janela é embrulhado uma vez, aqui). `?token=` só no
// SSE (`EventSource` não manda header), por `sseUrl`. Um 401 avisa `onUnauthorized` (o
// AccessProvider leva para Entrar).

const MOCK_KEY = 'nxtag:mock'

function explicitMock(): boolean {
  if (import.meta.env.VITE_MOCK === '1') return true
  if (typeof window === 'undefined') return false
  const q = new URLSearchParams(window.location.search).get('mock')
  if (q === '1') sessionStorage.setItem(MOCK_KEY, '1')
  if (q === '0') sessionStorage.removeItem(MOCK_KEY)
  return sessionStorage.getItem(MOCK_KEY) === '1'
}

const mockMode = explicitMock()

/** Modo mock explícito (fixo desde o load da aba). */
export const isMock = () => mockMode

// --- token do aparelho ------------------------------------------------------

export const TOKEN_HEADER = 'x-nxtag-token'
const TOKEN_KEY = 'nxtag:token'

const storage = () => (typeof window === 'undefined' ? null : window.localStorage)

export const getToken = (): string | null => storage()?.getItem(TOKEN_KEY) || null
export const setToken = (token: string) => storage()?.setItem(TOKEN_KEY, token.trim())
export const clearToken = () => storage()?.removeItem(TOKEN_KEY)

/** URL do SSE com `?token=` (o `EventSource` não manda header). Nunca é a URL da barra. */
export function sseUrl(path: string): string {
  const t = mockMode ? null : getToken()
  if (!t) return path
  return `${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(t)}`
}

/** Corpo do 401 do server (`code`: invalid_token | revoked | expired | unauthenticated). */
export type Unauthorized = { error: string; code: string; revokedBy?: string | null; revokedAt?: string | null; expiresAt?: string | null }

const unauthorizedListeners = new Set<(e: Unauthorized) => void>()

/** 401 numa chamada com o token do aparelho (ou sem token): o acesso não vale mais. */
export const onUnauthorized = (fn: (e: Unauthorized) => void) => {
  unauthorizedListeners.add(fn)
  return () => void unauthorizedListeners.delete(fn)
}

const isApiPath = (url: string) => {
  if (url.startsWith('/api/')) return true
  if (typeof window === 'undefined') return false
  try {
    const u = new URL(url, window.location.href)
    return u.origin === window.location.origin && u.pathname.startsWith('/api/')
  } catch {
    return false
  }
}

/**
 * Embrulha o `fetch` da janela: chamada a `/api/*` da mesma origem ganha o token do
 * aparelho; se a chamada já traz o seu próprio token (ex.: Entrar conferindo um token
 * colado), ele vale e o 401 fica com quem chamou.
 */
function installFetchAuth() {
  if (typeof window === 'undefined' || mockMode) return
  const w = window as Window & { __nxtagFetch?: boolean }
  if (w.__nxtagFetch) return
  w.__nxtagFetch = true
  const base = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!isApiPath(url)) return base(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const own = headers.has(TOKEN_HEADER)
    const token = getToken()
    if (!own && token) headers.set(TOKEN_HEADER, token)
    const res = await base(input, { ...init, headers })
    if (res.status === 401 && !own) {
      const body = (await res
        .clone()
        .json()
        .catch(() => null)) as Partial<Unauthorized> | null
      const ev: Unauthorized = { error: body?.error ?? 'Entre com um token para continuar.', code: body?.code ?? 'unauthenticated', ...body }
      unauthorizedListeners.forEach((fn) => fn(ev))
    }
    return res
  }
}

installFetchAuth()

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
    /** Corpo JSON do erro (ex.: `code`, `missing` no 403). */
    readonly body: Record<string, unknown> | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export type ApiErrorEvent = { id: number; message: string; status: number; path: string; at: number }

let seq = 0
const errorListeners = new Set<(e: ApiErrorEvent) => void>()

/** Erros de API (5xx/rede) para o aviso global do Shell. */
export const onApiError = (fn: (e: ApiErrorEvent) => void) => {
  errorListeners.add(fn)
  return () => void errorListeners.delete(fn)
}

function report(err: ApiError): ApiError {
  // 4xx é recusa de domínio (403 = falta capacidade: a feature mostra o motivo; 401 já
  // levou para Entrar); 5xx/rede é falha da API.
  if (err.status === 0 || err.status >= 500) {
    const ev = { id: ++seq, message: err.message, status: err.status, path: err.path, at: Date.now() }
    errorListeners.forEach((fn) => fn(ev))
  }
  return err
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function request<T>(path: string, mock: () => T | Promise<T>, init?: RequestInit): Promise<T> {
  if (mockMode) {
    await sleep(120 + Math.random() * 180)
    return structuredClone(await mock())
  }
  const method = init?.method ?? 'GET'
  let res: Response
  try {
    res = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } })
  } catch (e) {
    throw report(new ApiError(`API fora do ar (${method} ${path}): ${e instanceof Error ? e.message : String(e)}`, 0, path))
  }
  const isJson = res.headers.get('content-type')?.includes('application/json')
  const body = isJson ? ((await res.json().catch(() => null)) as unknown) : null
  if (res.ok && isJson) return body as T
  const serverMsg = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : null
  const msg =
    serverMsg ??
    (res.status >= 500 && !isJson
      ? `API fora do ar ou sem resposta (${method} ${path} → ${res.status})`
      : `${method} ${path} → ${res.status}${isJson ? '' : ' (resposta não-JSON)'}`)
  throw report(new ApiError(msg, res.ok ? 502 : res.status, path, body && typeof body === 'object' ? (body as Record<string, unknown>) : null))
}

export const post = <T>(path: string, body: unknown, mock: () => T | Promise<T>) =>
  request<T>(path, mock, { method: 'POST', body: JSON.stringify(body) })
