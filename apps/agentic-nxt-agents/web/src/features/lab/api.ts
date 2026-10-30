import { post, request } from '~/lib/http'
import { catalog } from './mock'
import type { GenerateRequest, GenerateResponse, LabCatalog } from './types'

export const getCatalog = () => request<LabCatalog>('/api/lab/catalog', () => catalog)

// histórico = lista de runs (mesma rota da feature run)
export { listRuns as listHistory } from '~/features/run/api'

// No mock, qualquer geração "devolve" o run real mais parecido.
export const generate = (req: GenerateRequest) =>
  post<GenerateResponse>('/api/lab/runs', req, () => {
    const n = req.batch ? Math.max(1, req.batch.scenarios.length) * req.batch.semanas.length * (req.batch.compareWithMain ? 2 : 1) : 1
    const id = req.target.kind === 'mastra' ? 'run-0142' : req.input.anamnese.skillLevel === 'intermediate' ? 'run-0137' : 'run-0139'
    return { runIds: Array.from({ length: n }, () => id) }
  })
