// Cliente das features. Cada `features/<x>/api.ts` chama `request(path, mockFn)`:
// com `VITE_MOCK=1` (ou sem server em :4748, via proxy `/api`) responde o mock da
// própria feature. Trocar mock por API real mexe só na pasta da feature.

const forceMock = import.meta.env.VITE_MOCK === '1'
let serverDown = false
const listeners = new Set<() => void>()

export const isMock = () => forceMock || serverDown
export const onMockChange = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

function markServerDown() {
  if (serverDown) return
  serverDown = true
  listeners.forEach((fn) => fn())
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function request<T>(path: string, mock: () => T | Promise<T>, init?: RequestInit): Promise<T> {
  if (!isMock()) {
    try {
      const res = await fetch(path, {
        ...init,
        headers: { 'content-type': 'application/json', ...init?.headers },
      })
      const isJson = res.headers.get('content-type')?.includes('application/json')
      if (res.ok && isJson) return (await res.json()) as T
      // proxy sem server responde 5xx/HTML: cai no mock.
      if (res.status >= 500 || !isJson) markServerDown()
      else throw new Error(`${init?.method ?? 'GET'} ${path} → ${res.status}`)
    } catch (err) {
      if (err instanceof TypeError) markServerDown()
      else throw err
    }
  }
  await sleep(120 + Math.random() * 180)
  return structuredClone(await mock())
}

export const post = <T>(path: string, body: unknown, mock: () => T | Promise<T>) =>
  request<T>(path, mock, { method: 'POST', body: JSON.stringify(body) })
