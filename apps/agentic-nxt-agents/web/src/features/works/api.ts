import { post, request } from '~/lib/http'
import { details, works } from './mock'
import type { Work, WorkDetail } from './types'

export const listWorks = () => request<Work[]>('/api/works', () => works)

export const getWork = (id: string) =>
  request<WorkDetail>(`/api/works/${id}`, () => {
    const d = details.find((w) => w.id === id) ?? details[0]
    return d
  })

export const sendToOperator = (id: string, text: string) =>
  post<{ ok: true }>(`/api/works/${id}/session/messages`, { text }, () => ({ ok: true }))

/** Fila "pronto para produção": validados, esperando merge + deploy (feitos por você). */
export const listShipQueue = () =>
  request<WorkDetail[]>('/api/works?status=ready-to-ship', () => details.filter((w) => w.status === 'ready-to-ship'))
