// Validação automática de um run: o grader da skill (expectations com evidência) e a
// checagem de formato dos cards, na mesma versão do run (main ou worktree do trabalho).
import { REPO_KEYS, resolveRoots, snapshot, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { checkFormat, type ZodDesc } from './format.js'
import { gradeMarkdown, type Exec } from './grader.js'
import { graderInputs, skillOf, stripAddons } from './skills.js'
import { QualityError, type Expectation, type RunLite, type RunValidation } from './types.js'

/** GET JSON de outra feature (in-process, pelo próprio Hono); `null` se não existir. */
export type FeatureGet = <T>(path: string) => Promise<T | null>

type WorkLite = { id: string; worktrees?: { repo: RepoKey; path: string }[]; closedAt?: string }

/** Raízes de um trabalho: a main sobrescrita repo a repo pelos worktrees dele (feature works). */
export async function rootsOfWork(workId: string | undefined, main: Roots, get: FeatureGet): Promise<{ roots: Roots; overridden: RepoKey[] }> {
  if (!workId) return { roots: { ...main }, overridden: [] }
  const work = await get<WorkLite>(`/api/works/${encodeURIComponent(workId)}`).catch(() => null)
  if (!work) throw new QualityError(`trabalho ${workId} não encontrado (GET /api/works/${workId})`, 404)
  const overrides: Partial<Roots> = {}
  for (const wt of work.worktrees ?? []) if (REPO_KEYS.includes(wt.repo) && wt.path) overrides[wt.repo] = wt.path
  return { roots: resolveRoots(overrides, main), overridden: Object.keys(overrides) as RepoKey[] }
}

export type SchemaReader = (roots: Roots) => Promise<Record<string, ZodDesc>>

/** Schemas do Mastra por raiz, com cache curto (o snapshot roda `tsx` em subprocesso). */
export function cachedSchemas(ttlMs = 5 * 60_000): SchemaReader {
  const cache = new Map<string, { at: number; p: Promise<Record<string, ZodDesc>> }>()
  return (roots) => {
    const key = `${roots.app}|${roots.mastra}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.p
    const p = snapshot(roots).then((s) => s.mastra.schemas)
    p.catch(() => cache.delete(key))
    cache.set(key, { at: Date.now(), p })
    return p
  }
}

export type ValidateDeps = { dataDir: string; main: Roots; get: FeatureGet; schemas: SchemaReader; exec?: Exec }

const FORMAT_TEXT = 'Resultado segue o formato dos cards do app'

export async function validateRun(run: RunLite, deps: ValidateDeps): Promise<RunValidation> {
  if (run.status !== 'ok') throw new QualityError(`run ${run.id} ${run.status === 'running' ? 'ainda está gerando' : 'falhou'}: nada para validar`, 409)
  const workId = run.source?.kind === 'worktree' ? run.source.workId : undefined
  const { roots } = await rootsOfWork(workId, deps.main, deps.get)
  const expectations: Expectation[] = []

  const match = skillOf(run)
  let graderNote: string | undefined
  let inputs: Record<string, unknown> | undefined
  let label = 'sem grader de skill'
  if (match.skill) {
    inputs = graderInputs(run)
    label = `${match.skill} · grade_runs.py${workId && roots.agents !== deps.main.agents ? ` (worktree ${workId})` : ' (main)'}`
    try {
      const g = await gradeMarkdown({ dataDir: deps.dataDir, agentsRoot: roots.agents, skill: match.skill, runId: run.id, markdown: stripAddons(run.markdown), inputs, exec: deps.exec })
      expectations.push(...g.expectations.map((e) => ({ ...e, source: 'grader' as const })))
      if (run.input.includeWarmup || run.input.includeMobility) graderNote = 'aquecimento e mobilidade ficam fora deste grader (skills próprias)'
    } catch (e) {
      graderNote = e instanceof Error ? e.message : String(e)
      label = `${match.skill} · grader não rodou`
    }
  } else graderNote = 'reason' in match ? match.reason : undefined

  let schemas: Record<string, ZodDesc> | null = null
  let snapshotError: string | undefined
  const mastraSchema = run.input.product === 'weight-training'
  if (mastraSchema)
    try {
      schemas = await deps.schemas(roots)
    } catch (e) {
      snapshotError = (e instanceof Error ? e.message : String(e)).split('\n')[0]
    }
  const format = checkFormat(run.json, schemas, { mastraSchema, snapshotError })
  expectations.push({
    text: FORMAT_TEXT,
    passed: format.ok,
    evidence: format.ok ? `ok: ${format.checked}` : `${format.problems.length} problema(s): ${format.problems.slice(0, 4).join('; ')}${format.problems.length > 4 ? '; …' : ''}`,
    source: 'format',
  })

  const passed = expectations.filter((e) => e.passed).length
  return {
    runId: run.id,
    grader: label,
    skill: match.skill,
    ...(graderNote ? { graderNote } : {}),
    ...(inputs ? { graderInputs: inputs } : {}),
    agentsRoot: roots.agents,
    passRate: Math.round((passed / expectations.length) * 1000) / 1000,
    expectations,
    format,
    ranAt: new Date().toISOString(),
  }
}
