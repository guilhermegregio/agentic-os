// Feature Qualidade: validação automática do run, feedback → operador, rerun com a mesma
// seed e a tela Qualidade (suites base × last, botões de eval e verify por script).
//
//   GET    /api/runs/:id/validation            grader da skill + formato dos cards (cache)
//   POST   /api/runs/:id/validation            revalidar
//   GET    /api/runs/:id/feedback               / POST (salvar)
//   GET    /api/runs/:id/feedback/export        `feedback.json` do eval-viewer
//   POST   /api/runs/:id/feedback/send          { workId? } → conversa do operador do trabalho
//   POST   /api/runs/:id/rerun                  mesma entrada e seed → { runId, previousId }
//   GET    /api/quality?workId=                 suites, verify e jobs da versão
//   POST   /api/quality/:action                 eval|snapshot|review|promote { skill, workId?, confirm? }
//   POST   /api/quality/verify                  { script, workId? }
//   GET    /api/quality/jobs/:id                andamento/resultado de um botão
//   GET    /api/quality/review?skill=&workId=   review.html (base × last)
//
// O run vem da feature lab (`GET /api/runs/:id`, `POST /api/lab/runs`) e a conversa da
// feature works (`POST /api/works/:id/session/messages`), sempre pela API delas.
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context, Hono } from 'hono'
import type { Roots } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { need } from '../access/access.js'
import type { Cap } from '../access/caps.js'
import { QualityActions, type ProcsLike } from './actions.js'
import { emptyFeedback, hasFeedback, normalizeFeedback, operatorMessage, toEvalViewer } from './feedback.js'
import type { Exec } from './grader.js'
import { QualityStore, verifyKey } from './store.js'
import { listSkills, readSuite } from './suites.js'
import { QualityError, type QualityAction, type QualityReport, type RunLite, type RunValidation, type VerifyResult } from './types.js'
import { cachedSchemas, rootsOfWork, validateRun, type FeatureGet, type SchemaReader } from './validation.js'

export type QualityDeps = {
  store: QualityStore
  dataDir: string
  main: Roots
  get: FeatureGet
  post: <T>(path: string, body: unknown) => Promise<{ status: number; body: T }>
  actions: QualityActions
  schemas: SchemaReader
  exec?: Exec
}

const fail = (c: Context, e: unknown) => {
  if (e instanceof QualityError) return c.json({ error: e.message }, e.status)
  console.error('quality:', e)
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 422)
}

const body = async <T>(c: Context): Promise<T> => (await c.req.json().catch(() => ({}))) as T

/** Scripts geradores e pós-processadores do nxtapp-vps (`packages/nxt-*-script`). */
async function listScripts(mastraRoot: string): Promise<{ name: string; hasVerify: boolean }[]> {
  const dir = join(mastraRoot, 'packages')
  const names = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^nxt-.+-script$/.test(e.name)).map((e) => e.name)
  const out = await Promise.all(
    names.map(async (name) => {
      const pkg = await readFile(join(dir, name, 'package.json'), 'utf8').then((s) => JSON.parse(s) as { scripts?: Record<string, string> }).catch(() => null)
      return { name, hasVerify: !!pkg?.scripts?.verify }
    }),
  )
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** promote e snapshot reescrevem a base versionada (`qualidade:promover`); eval, review e verify só rodam (`lab:script`). */
export const qualityCap = (c: Context): Cap => (['promote', 'snapshot'].includes(c.req.param('action') ?? '') ? 'qualidade:promover' : 'lab:script')

export function mount(app: Hono, d: QualityDeps): void {
  const run = async (id: string) => {
    const r = await d.get<RunLite>(`/api/runs/${encodeURIComponent(id)}`)
    if (!r?.id) throw new QualityError(`run ${id} não encontrado`, 404)
    return r
  }

  const validate = async (r: RunLite): Promise<RunValidation> => {
    const v = await validateRun(r, { dataDir: d.dataDir, main: d.main, get: d.get, schemas: d.schemas, exec: d.exec })
    await d.store.saveValidation(v)
    return v
  }

  app.get('/api/runs/:id/validation', need('ver'), async (c) => {
    try {
      const cached = await d.store.getValidation(c.req.param('id'))
      if (cached) return c.json(cached)
      return c.json(await validate(await run(c.req.param('id'))))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/runs/:id/validation', need('lab:script'), async (c) => {
    try {
      return c.json(await validate(await run(c.req.param('id'))))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/runs/:id/feedback', need('ver'), async (c) => {
    try {
      const r = await run(c.req.param('id'))
      return c.json((await d.store.getFeedback(r.id)) ?? emptyFeedback(r.id))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/runs/:id/feedback', need('feedback'), async (c) => {
    try {
      const r = await run(c.req.param('id'))
      const fb = normalizeFeedback(r.id, await body(c), await d.store.getFeedback(r.id))
      await d.store.saveFeedback(fb)
      return c.json(fb)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/runs/:id/feedback/export', need('ver'), async (c) => {
    try {
      const r = await run(c.req.param('id'))
      const fb = (await d.store.getFeedback(r.id)) ?? emptyFeedback(r.id)
      c.header('content-disposition', `attachment; filename="feedback-${r.id}.json"`)
      return c.json(toEvalViewer(r, fb))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/runs/:id/feedback/send', need('feedback'), async (c) => {
    try {
      const r = await run(c.req.param('id'))
      const b = await body<{ workId?: string }>(c)
      const workId = b.workId || r.workId || (r.source?.kind === 'worktree' ? r.source.workId : undefined)
      if (!workId) throw new QualityError('este run é da versão no ar (main) e não tem trabalho: gere o run na versão de um trabalho ou peça um ajuste para abrir um', 409)
      const fb = await d.store.getFeedback(r.id)
      if (!fb || !hasFeedback(fb)) throw new QualityError('sem feedback salvo para enviar: dê nota ou comentário primeiro', 409)
      let validation = await d.store.getValidation(r.id)
      if (!validation && r.status === 'ok') validation = await validate(r).catch(() => null)
      const text = operatorMessage({ run: r, validation, feedback: fb, dataDir: d.dataDir })
      const res = await d.post<{ error?: string; sessionId?: string }>(`/api/works/${encodeURIComponent(workId)}/session/messages`, { text })
      if (res.status >= 400) throw new QualityError(`o operador do trabalho ${workId} não recebeu: ${res.body?.error ?? res.status}`, res.status === 404 ? 404 : 409)
      const sentAt = new Date().toISOString()
      await d.store.saveFeedback({ ...fb, sentToAgentAt: sentAt, sentToWork: workId })
      return c.json({ workId, sentAt, sessionId: res.body?.sessionId })
    } catch (e) {
      return fail(c, e)
    }
  })

  // rerun gera de novo pelo mesmo alvo: Mastra pede lab:mastra
  const rerunCap = async (c: Context): Promise<Cap> => {
    const r = await d.get<RunLite & { target?: { kind?: string } }>(`/api/runs/${encodeURIComponent(c.req.param('id') ?? '')}`).catch(() => null)
    return r?.target?.kind === 'mastra' ? 'lab:mastra' : 'lab:script'
  }

  app.post('/api/runs/:id/rerun', need(rerunCap), async (c) => {
    try {
      const r = await run(c.req.param('id'))
      const res = await d.post<{ runIds?: string[]; error?: string }>('/api/lab/runs?wait=1', { target: r.target, source: r.source, input: { ...r.input, seed: r.seed } })
      if (res.status >= 400 || !res.body?.runIds?.length) throw new QualityError(`rerun falhou: ${res.body?.error ?? res.status}`, res.status === 404 ? 404 : 422)
      return c.json({ runId: res.body.runIds[0], previousId: r.id, seed: r.seed })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/quality', need('ver'), async (c) => {
    try {
      const workId = c.req.query('workId') || undefined
      const { roots, overridden } = await rootsOfWork(workId, d.main, d.get)
      const kind = workId ? 'worktree' : 'main'
      const agentsKind = overridden.includes('agents') ? 'worktree' : 'main'
      const [history, skills, scripts, verifyAll, jobs] = await Promise.all([d.store.history(), listSkills(roots.agents), listScripts(roots.mastra), d.store.verifyResults(), d.store.listJobs()])
      const mineJobs = await Promise.all(jobs.filter((j) => j.workId === workId).slice(0, 30).map((j) => d.actions.refresh(j)))
      const suites = await Promise.all(skills.map((skill) => readSuite({ agentsRoot: roots.agents, skill, source: agentsKind, ...(agentsKind === 'worktree' ? { workId } : {}), history, exec: d.exec })))
      const verifyWork = overridden.includes('mastra') ? workId : undefined
      const verify: VerifyResult[] = scripts.map((s) => {
        const runningJob = mineJobs.find((j) => j.action === 'verify' && j.subject === s.name && j.status === 'running')
        const last = verifyAll[verifyKey(s.name, verifyWork)]
        const src = verifyWork ? 'worktree' : 'main'
        if (runningJob) return { script: s.name, status: 'running', passed: 0, total: 0, durationMs: 0, at: runningJob.startedAt, note: 'rodando…', source: src, ...(verifyWork ? { workId: verifyWork } : {}), jobId: runningJob.id }
        if (last) return last
        return {
          script: s.name,
          status: 'never',
          passed: 0,
          total: 0,
          durationMs: 0,
          at: null,
          note: s.hasVerify ? 'nunca rodou nesta versão — clique ▶ verify' : 'pacote sem script "verify" no package.json',
          source: src,
          ...(verifyWork ? { workId: verifyWork } : {}),
        }
      })
      const report: QualityReport = {
        source: { kind, ...(workId ? { workId } : {}), agentsRoot: roots.agents, mastraRoot: roots.mastra, agentsWorktree: overridden.includes('agents'), mastraWorktree: overridden.includes('mastra') },
        suites,
        verify,
        jobs: mineJobs,
      }
      return c.json(report)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/quality/jobs/:id', need('ver'), async (c) => {
    const j = await d.store.getJob(c.req.param('id'))
    if (!j) return c.json({ error: 'job não encontrado' }, 404)
    try {
      return c.json(await d.actions.refresh(j))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/quality/review', need('ver'), async (c) => {
    try {
      const skill = c.req.query('skill') ?? ''
      const workId = c.req.query('workId') || undefined
      if (!/^[a-z0-9][\w.-]{0,80}$/.test(skill)) throw new QualityError('skill obrigatória', 400)
      const { roots, overridden } = await rootsOfWork(workId, d.main, d.get)
      const file = overridden.includes('agents') ? join(roots.agents, 'evaluations', skill, 'review.html') : join(d.dataDir, 'quality', 'reviews', `${skill}-main.html`)
      if (!existsSync(file)) throw new QualityError(`review de ${skill} ainda não foi gerado nesta versão — clique "gerar review"`, 404)
      return c.html(await readFile(file, 'utf8'))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/quality/:action', need(qualityCap), async (c) => {
    try {
      const action = c.req.param('action') as QualityAction
      const b = await body<{ skill?: string; script?: string; workId?: string; confirm?: string }>(c)
      const job = await d.actions.start({ action, subject: String((action === 'verify' ? b.script : b.skill) ?? ''), workId: b.workId || undefined, confirm: b.confirm })
      return c.json({ jobId: job.id, job }, 202)
    } catch (e) {
      return fail(c, e)
    }
  })
}

export function register(app: Hono, ctx: AppContext): void {
  const headers: Record<string, string> = ctx.cfg?.token ? { 'x-nxtag-token': ctx.cfg.token } : {}
  const get: FeatureGet = async <T>(path: string) => {
    const r = await app.request(path, { headers })
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null
    return (await r.json()) as T
  }
  const post = async <T>(path: string, data: unknown) => {
    const r = await app.request(path, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(data) })
    const json = r.headers.get('content-type')?.includes('application/json') ? ((await r.json().catch(() => null)) as T) : (null as T)
    return { status: r.status, body: json }
  }
  const store = new QualityStore(ctx.dataDir)
  const actions = new QualityActions({ store, procs: ctx.procs as unknown as ProcsLike, dataDir: ctx.dataDir, main: ctx.roots, get })
  mount(app, { store, dataDir: ctx.dataDir, main: ctx.roots, get, post, actions, schemas: cachedSchemas() })
}
