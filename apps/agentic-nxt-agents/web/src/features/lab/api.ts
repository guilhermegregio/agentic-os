import { isMock, post, request } from '~/lib/http'
import type { ProductId } from '~/lib/types'
import { catalog, compareMock, generateMock, mastraMock, presetsMock } from './mock'
import type { CompareView, GenerateRequest, GenerateResponse, LabCatalog, MastraStatus, Preset } from './types'

export const getCatalog = () => request<LabCatalog>('/api/lab/catalog', () => catalog)

// histórico = lista de runs (mesma rota da feature run)
export { listRuns as listHistory } from '~/features/run/api'

export const getMastraStatus = (workId?: string) =>
  request<MastraStatus>(`/api/lab/mastra${workId ? `?workId=${encodeURIComponent(workId)}` : ''}`, () => mastraMock)

/**
 * Gera um run, um lote ou o par no ar × trabalho. O erro da API (`{ error }`: o que
 * falta no Mastra local, banco recusado, anamnese inválida…) sobe com a mensagem.
 */
export async function generate(req: GenerateRequest): Promise<GenerateResponse> {
  if (!isMock()) {
    const res = await fetch('/api/lab/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) }).catch(() => null)
    const body = (await res?.json().catch(() => null)) as (GenerateResponse & { error?: string }) | null
    if (res && body && res.status < 500) {
      if (!res.ok) throw new Error(body.error ?? `POST /api/lab/runs → ${res.status}`)
      return body
    }
  }
  return post<GenerateResponse>('/api/lab/runs', req, () => generateMock(req))
}

export const getCompare = (id: string) => request<CompareView>(`/api/lab/compares/${id}`, () => compareMock(id))

export const listPresets = (product: ProductId) => request<Preset[]>(`/api/lab/presets?product=${product}`, () => presetsMock(product))

export const savePreset = (p: Pick<Preset, 'product' | 'label' | 'answers' | 'flags'>) =>
  post<Preset>('/api/lab/presets', p, () => ({ ...p, id: `preset-${Date.now()}`, source: 'saved' as const }))
