import { isMock, post, request, sseUrl } from '~/lib/http'
import { PRODUCTS } from '~/lib/types'
import { withFlow } from './flow.mock'
import { details, works } from './mock'
import type { RepoKey } from '~/lib/types'
import type { RulesDiff, Work, WorkDetail, OperatorModel, PermissionMode } from './types'
import { mockDryRun, mockPlan, type DeployStatus, type DryRunView, type PlanView, type RunView } from './publish'

export const listWorks = () => request<Work[]>('/api/works', () => works)

export const getWork = (id: string) =>
  request<WorkDetail>(`/api/works/${id}`, () => {
    const d = details.find((w) => w.id === id) ?? details[0]
    return d
  })

/** Aba "Regras" do trabalho `regras`: diferença entre o no ar (main) e o worktree, regra a regra. */
export const getRulesDiff = (id: string) => request<RulesDiff>(`/api/works/${id}/rules-diff`, () => ({ workId: id, generators: [] }))

export const sendToOperator = (id: string, text: string, attachments?: string[]) =>
  post<{ ok: true }>(`/api/works/${id}/session/messages`, { text, ...(attachments?.length ? { attachments } : {}) }, () => ({ ok: true }))

export const interruptOperator = (id: string) => post<{ ok: boolean }>(`/api/works/${id}/session/interrupt`, {}, () => ({ ok: true }))

export const setOperatorConfig = (id: string, cfg: { permissionMode?: PermissionMode; model?: OperatorModel }) =>
  post<{ permissionMode?: PermissionMode; model?: OperatorModel }>(`/api/works/${id}/session/config`, cfg, () => cfg)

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

// --- Plano antes de editar (plano agentic-nxt-fluxo-do-trabalho) ----------------------------

/** Aprovar o plano: libera a escrita nos worktrees dos repos do plano (proposta de regras: aceita). */
export const approvePlan = (id: string) =>
  act<WorkDetail>(`/api/works/${id}/plan/approve`, {}, () => {
    const d = mockWork(id)
    const workPlan = { ...d.workPlan, status: 'accepted' as const, approvedAt: new Date().toISOString(), approvedBy: 'você' }
    return withFlow({ ...d, step: 3, status: 'working', workPlan, progress: undefined })
  })

/** "Pedir ajuste": o texto vai ao assistente; o plano espera a versão nova (escrita segue travada). */
export const revisePlan = (id: string, text: string) =>
  act<WorkDetail>(`/api/works/${id}/plan/revise`, { text }, () => {
    const d = mockWork(id)
    const workPlan = { ...d.workPlan, status: 'revising' as const, revisions: [...d.workPlan.revisions, { text, at: new Date().toISOString() }] }
    return withFlow({ ...d, status: 'working', workPlan, progress: undefined })
  })

/** Encerrar: só remove com `confirm` igual ao id do trabalho. */
export const closeWork = (id: string, confirm: string) =>
  act<{ removed: string[]; kept: string[]; mainsUntouched: boolean }>(`/api/works/${id}/close`, { confirm }, () => ({ removed: [], kept: [], mainsUntouched: true }))

// --- Publicar (receita fixa; executa o servidor) ----------------------------------------------

/** Ligado (`NXTAG_DEPLOY=1`)? Publicação em andamento? O servidor confere capacidade (`enforced`)? */
export const getDeployStatus = () => request<DeployStatus>('/api/deploy/status', () => ({ enabled: true, enforced: true, busy: null }))

const mockWork = (id: string) => details.find((w) => w.id === id) ?? details[0]
const names = Object.fromEntries(Object.entries(PRODUCTS).map(([k, v]) => [k, v.name]))

export const getPublishPlan = (id: string) => request<PlanView>(`/api/works/${id}/publish/plan`, () => mockPlan(mockWork(id), names))

/** Dry-run (admin e operador): os comandos exatos e as checagens, sem mudar nada. */
export const publishDryRun = (id: string) => act<DryRunView>(`/api/works/${id}/publish/dry-run`, {}, () => mockDryRun(mockWork(id), mockPlan(mockWork(id), names)))

/** Publicar (só admin): `confirm` = nome do produto. O log vem por `publishEventsUrl`. */
export const runPublish = (id: string, confirm: string) => act<RunView>(`/api/works/${id}/publish/run`, { confirm }, () => ({}) as RunView)

/** Desfazer (rollback), só admin. */
export const rollbackPublish = (id: string) => act<RunView>(`/api/works/${id}/publish/rollback`, {}, () => ({}) as RunView)

/** SSE do log ao vivo (token em `?token=`). */
export const publishEventsUrl = (id: string) => sseUrl(`/api/works/${id}/publish/events`)
