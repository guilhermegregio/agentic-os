// Versão da geração: "no ar" (main dos repos NXT) ou o worktree de um trabalho. Os
// trabalhos são da feature works; o Lab só os consulta pela API dela
// (`GET /api/works`, `GET /api/works/:id` → `worktrees[{ repo, path }]`), sem importar
// o código dela. Sem a feature (ou sem o trabalho), só a main fica disponível.
import { existsSync } from 'node:fs'
import { gitInfos, REPO_KEYS, resolveRoots, type ProductId, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { LabError, type RunSource, type Shas, type SourceOption } from './types.js'

/** GET JSON de outra feature (in-process, pelo próprio Hono); `null` se não existir. */
export type FeatureGet = <T>(path: string) => Promise<T | null>

type WorkLite = { id: string; title?: string; branch?: string; product?: ProductId; status?: string }
type WorkDetailLite = WorkLite & { worktrees?: { repo: RepoKey; path: string; branch?: string }[] }

export async function listSources(get: FeatureGet): Promise<SourceOption[]> {
  const out: SourceOption[] = [{ kind: 'main', label: 'No ar (main)' }]
  const works = (await get<WorkLite[]>('/api/works').catch(() => null)) ?? []
  for (const w of Array.isArray(works) ? works : []) {
    if (!w?.id || w.status === 'published') continue
    out.push({ kind: 'worktree', workId: w.id, label: w.title ? `${w.id} · ${w.title}` : w.id, branch: w.branch, product: w.product })
  }
  return out
}

export type ResolvedSource = { source: RunSource; roots: Roots; workId?: string }

/** Raízes da versão: main, ou a main sobrescrita repo a repo pelos worktrees do trabalho. */
export async function resolveSource(source: RunSource | undefined, main: Roots, get: FeatureGet): Promise<ResolvedSource> {
  if (!source || source.kind === 'main') return { source: { kind: 'main' }, roots: { ...main } }
  if (source.kind !== 'worktree' || !source.workId) throw new LabError('versão inválida: use { kind: "main" } ou { kind: "worktree", workId }', 400)
  const work = await get<WorkDetailLite>(`/api/works/${encodeURIComponent(source.workId)}`).catch(() => null)
  if (!work) throw new LabError(`trabalho ${source.workId} não encontrado (GET /api/works/${source.workId})`, 404)
  const overrides: Partial<Roots> = {}
  for (const wt of work.worktrees ?? []) {
    if (!REPO_KEYS.includes(wt.repo) || !wt.path) continue
    if (!existsSync(wt.path)) throw new LabError(`worktree de ${wt.repo} do trabalho ${source.workId} não existe: ${wt.path}`, 422)
    overrides[wt.repo] = wt.path
  }
  return { source: { kind: 'worktree', workId: source.workId }, roots: resolveRoots(overrides, main), workId: source.workId }
}

/** Sha curto de cada repo usado e quais estavam sujos. */
export async function shasOf(roots: Roots, repos: RepoKey[] = REPO_KEYS): Promise<{ shas: Shas; dirty: RepoKey[] }> {
  const infos = await gitInfos(roots)
  const shas: Shas = {}
  const dirty: RepoKey[] = []
  for (const k of repos) {
    if (infos[k].sha) shas[k] = infos[k].sha!.slice(0, 7)
    if (infos[k].dirty) dirty.push(k)
  }
  return { shas, dirty }
}
