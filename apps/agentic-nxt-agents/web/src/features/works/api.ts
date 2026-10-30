import { isMock, post, request } from '~/lib/http'
import { details, works } from './mock'
import type { RepoKey } from '~/lib/types'
import type { Work, WorkDetail } from './types'

export const listWorks = () => request<Work[]>('/api/works', () => works)

export const getWork = (id: string) =>
  request<WorkDetail>(`/api/works/${id}`, () => {
    const d = details.find((w) => w.id === id) ?? details[0]
    return d
  })

export const sendToOperator = (id: string, text: string) =>
  post<{ ok: true }>(`/api/works/${id}/session/messages`, { text }, () => ({ ok: true }))

export const interruptOperator = (id: string) => post<{ ok: boolean }>(`/api/works/${id}/session/interrupt`, {}, () => ({ ok: true }))

export const resolvePermission = (id: string, permissionId: string, behavior: 'allow' | 'deny') =>
  post<{ ok: boolean }>(`/api/works/${id}/session/permissions/${permissionId}`, { behavior }, () => ({ ok: true }))

/** Fila "pronto para produção": validados, esperando merge + deploy (feitos por você). */
export const listShipQueue = () =>
  request<WorkDetail[]>('/api/works?status=ready-to-ship', () => details.filter((w) => w.status === 'ready-to-ship'))

/**
 * Ação humana: como `post`, mas a recusa (409) volta com o motivo em linguagem simples
 * (`{ error }` do server) em vez de só o status.
 */
async function act<T>(path: string, body: unknown, mock: () => T): Promise<T> {
  if (isMock()) return post<T>(path, body, mock)
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? `${path} → ${res.status}`)
  return data
}

const mockAction = (id: string, patch: Partial<WorkDetail>) => () => ({ ...(details.find((w) => w.id === id) ?? details[0]), ...patch })

/** "Validar" (5 → 6). Recusa (409) com o motivo quando o checklist não fechou. */
export const validateWork = (id: string) => act<WorkDetail>(`/api/works/${id}/validate`, {}, mockAction(id, { step: 6, status: 'ready-to-ship' }))

/** "Marcar como no ar" (6 → 7). Recusa (409) dizendo qual repo falta mergear. */
export const publishWork = (id: string) => act<WorkDetail>(`/api/works/${id}/publish`, {}, mockAction(id, { step: 7, status: 'published' }))

export const prepareWork = (id: string, repos: RepoKey[]) =>
  act<{ worktrees: { repo: RepoKey; path: string }[] }>(`/api/works/${id}/prepare`, { repos }, () => ({ worktrees: [] }))

/** Encerrar: só remove com `confirm` igual ao id do trabalho. */
export const closeWork = (id: string, confirm: string) =>
  act<{ removed: string[]; kept: string[]; mainsUntouched: boolean }>(`/api/works/${id}/close`, { confirm }, () => ({ removed: [], kept: [], mainsUntouched: true }))
