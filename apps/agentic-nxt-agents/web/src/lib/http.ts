// Cliente das features. Cada `features/<x>/api.ts` chama `request(path, mockFn)`.
// O mock só responde quando pedido explicitamente: `VITE_MOCK=1` no build/dev ou
// `?mock=1` na URL (vale para a aba até `?mock=0`). Fora disso, 4xx/5xx, resposta
// não-JSON e rede caída viram `ApiError` com o `{ error }` do server — e um aviso
// global (`onApiError`) para o Shell mostrar mesmo que a feature não trate.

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

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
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
  // 4xx é recusa de domínio: a feature mostra no lugar certo; 5xx/rede é falha da API.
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
  throw report(new ApiError(msg, res.ok ? 502 : res.status, path))
}

export const post = <T>(path: string, body: unknown, mock: () => T | Promise<T>) =>
  request<T>(path, mock, { method: 'POST', body: JSON.stringify(body) })
