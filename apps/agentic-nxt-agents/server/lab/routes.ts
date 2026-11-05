// Feature Lab: gerar treinos pelo script determinístico ou pelo workflow do Mastra
// local, na versão no ar (main) ou no worktree de um trabalho, e guardar os runs.
//
//   GET    /api/lab/catalog?product=        alvos (da main) + versões (main + trabalhos)
//   GET    /api/lab/targets?workId=&product= alvos da versão
//   GET    /api/lab/mastra?workId=          pré-condições do Mastra local (o que falta)
//   GET    /api/lab/presets?product=        specs/anamnese.json + salvos
//   POST   /api/lab/presets                 salvar respostas como preset
//   DELETE /api/lab/presets/:id
//   POST   /api/lab/runs[?wait=0|1]         um run, lote (cenários × semanas), ciclo completo
//                                           (`batch.cycle`) ou no ar × trabalho → { runIds, compareId?, cycleId? }
//                                           cada run grava `by`: `operator` com o token do assistente,
//                                           `human` com o acesso de uma pessoa (`by.ts`)
//   GET    /api/lab/compares?product=&workId= / GET /api/lab/compares/:id
//   GET    /api/cycles?product=&workId=     ciclos completos { id, title, createdAt, … }
//   GET    /api/cycles/:id                  Cycle: semanas × fase do produto, validações, progressão
//   GET    /api/runs?product=&pairId=&workId=&compareId=&cycleId=&status=&by=
//   GET    /api/runs/:id
//
// Alvos do catálogo trazem `generatorId`, `weeks` e `constraints` da regra do gerador e
// `cost` (script: zero; Mastra: faixa por semana dos runs reais ou "sem histórico").
import type { Context, Hono } from 'hono'
import type { ProductId } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { byOf } from './by.js'
import { Lab } from './lab.js'
import { deletePreset, listPresets, savePreset } from './presets.js'
import { createMastraRunner, mastraStatus, preflight, restartMastra, stopMastra } from './runners/mastra.js'
import { generateWithScript } from './runners/script.js'
import { listSources, resolveSource, type FeatureGet } from './sources.js'
import { LabStore, Queue, summarize } from './store.js'
import { listTargets } from './targets.js'
import { LabError, type GenerateRequest, type RunRecord } from './types.js'
import { need } from '../access/access.js'
import type { Cap } from '../access/caps.js'

/** Gerações simultâneas (cada script é um subprocesso; o Mastra local enfileira sozinho). */
export const LAB_CONCURRENCY = 3

/**
 * O front cai no mock quando a API responde 5xx (proxy sem server); erro de domínio
 * sai como 4xx com `{ error }` para a mensagem chegar na tela.
 */
function fail(c: Context, e: unknown) {
  if (e instanceof LabError) return c.json({ error: e.message }, e.status >= 500 ? 422 : e.status)
  return c.json({ error: e instanceof Error ? e.message : String(e) }, 422)
}

/** Gerar pelo Mastra pede `lab:mastra`; pelo script (ou pedido sem alvo legível), `lab:script`. */
export const runCap = async (c: Context): Promise<Cap> => {
  const req = (await c.req.json().catch(() => null)) as Partial<GenerateRequest> | null
  return req?.target?.kind === 'mastra' ? 'lab:mastra' : 'lab:script'
}

export async function register(app: Hono, ctx: AppContext) {
  const store = new LabStore(ctx.dataDir)
  const headers: Record<string, string> = ctx.cfg?.token ? { 'x-nxtag-token': ctx.cfg.token } : {}
  // outras features (works, products, quality) pela API delas, in-process
  const get: FeatureGet = async <T>(path: string) => {
    const r = await app.request(path, { headers })
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null
    return (await r.json()) as T
  }
  const mastraDeps = { procs: ctx.procs, dataDir: ctx.dataDir, mainRoots: ctx.roots }
  const lab = new Lab({
    store,
    queue: new Queue(LAB_CONCURRENCY),
    main: ctx.roots,
    dataDir: ctx.dataDir,
    get,
    runners: { script: generateWithScript, mastra: createMastraRunner(mastraDeps) },
  })
  await lab.recoverInterrupted()

  const product = (c: Context) => (c.req.query('product') as ProductId | undefined) || undefined
  const rootsOf = async (c: Context) => (await resolveSource(c.req.query('workId') ? { kind: 'worktree', workId: c.req.query('workId') } : { kind: 'main' }, ctx.roots, get)).roots

  app.get('/api/lab/catalog', need('ver'), async (c) => {
    try {
      const p = product(c)
      const [targets, sources] = await Promise.all([listTargets(ctx.roots), listSources(get)])
      return c.json({ targets: await lab.describeTargets(targets.filter((t) => !p || t.product === p), ctx.roots), sources: sources.filter((s) => !p || !s.product || s.product === p) })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/lab/targets', need('ver'), async (c) => {
    try {
      const p = product(c)
      const roots = await rootsOf(c)
      return c.json(await lab.describeTargets((await listTargets(roots)).filter((t) => !p || t.product === p), roots))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/lab/mastra', need('ver'), async (c) => {
    try {
      const roots = await rootsOf(c)
      const pf = await preflight(roots, ctx.roots, { dataDir: ctx.dataDir })
      return c.json({ root: roots.mastra, ok: pf.ok, problems: pf.ok ? [] : pf.problems, proc: await mastraStatus(roots.mastra, mastraDeps) })
    } catch (e) {
      return fail(c, e)
    }
  })

  // Mastra do Lab sob controle do app (o assistente usa isto, nunca kill por PID):
  // reiniciar = derrubar, recompilar os scripts e subir de novo; `?workId=` = worktree do trabalho.
  app.post('/api/lab/mastra/restart', need('lab:mastra'), async (c) => {
    try {
      const roots = await rootsOf(c)
      const pf = await preflight(roots, ctx.roots, { dataDir: ctx.dataDir })
      if (!pf.ok) return c.json({ error: pf.problems.join('; '), problems: pf.problems }, pf.status)
      return c.json(await restartMastra(roots.mastra, pf.env, mastraDeps))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/lab/mastra/stop', need('lab:mastra'), async (c) => {
    try {
      const roots = await rootsOf(c)
      return c.json({ stopped: await stopMastra(roots.mastra, mastraDeps), proc: await mastraStatus(roots.mastra, mastraDeps) })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/lab/presets', need('ver'), async (c) => {
    try {
      return c.json(await listPresets(store, await rootsOf(c), product(c)))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/lab/presets', need('lab:script'), async (c) => {
    try {
      return c.json(await savePreset(store, await c.req.json()), 201)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.delete('/api/lab/presets/:id', need('lab:script'), async (c) => {
    try {
      await deletePreset(store, c.req.param('id'))
      return c.json({ ok: true })
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/lab/runs', need(runCap), async (c) => {
    let req: GenerateRequest
    try {
      req = await c.req.json()
    } catch {
      return c.json({ error: 'corpo JSON inválido' }, 400)
    }
    if (!req || typeof req !== 'object') return c.json({ error: 'corpo JSON inválido' }, 400)
    // quem disparou sai do acesso, não do corpo (o assistente nunca grava `human`)
    req = { ...req, by: byOf(c, req.by) }
    try {
      const { runIds, compareId, cycleId, cycleIds, done } = await lab.generate(req)
      const ids = { runIds, ...(compareId ? { compareId } : {}), ...(cycleId ? { cycleId, cycleIds } : {}) }
      // um run: espera o resultado (o front abre o run em seguida); lote: devolve já
      const wait = c.req.query('wait') ? c.req.query('wait') !== '0' : !req.batch
      if (!wait) {
        done.catch(() => {})
        return c.json(ids, 202)
      }
      const runs = await done
      const failed = runs.filter((r) => r.status === 'failed')
      if (failed.length === runs.length) return c.json({ error: failed[0].error ?? 'geração falhou', ...ids }, 422)
      return c.json(ids)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/lab/compares', need('ver'), async (c) => {
    try {
      const p = product(c)
      const workId = c.req.query('workId')
      const all = (await store.listCompares()).filter((x) => (!p || x.product === p) && (!workId || x.workId === workId))
      return c.json(await Promise.all(all.map((x) => lab.compareView(x))))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/lab/compares/:id', need('ver'), async (c) => {
    const cmp = await store.getCompare(c.req.param('id'))
    if (!cmp) return c.json({ error: 'comparação não encontrada' }, 404)
    return c.json(await lab.compareView(cmp))
  })

  app.get('/api/cycles', need('ver'), async (c) => {
    const p = product(c)
    const workId = c.req.query('workId')
    const all = (await store.listCycles()).filter((x) => (!p || x.product === p) && (!workId || x.workId === workId))
    return c.json(all.map((x) => ({ id: x.id, title: x.title, createdAt: x.createdAt, product: x.product, generator: x.generatorId, target: x.target, source: x.source, weeks: x.plan.length, ...(x.compareWith ? { compareWith: x.compareWith } : {}) })))
  })

  app.get('/api/cycles/:id', need('ver'), async (c) => {
    try {
      const cyc = await store.getCycle(c.req.param('id'))
      if (!cyc) return c.json({ error: `ciclo ${c.req.param('id')} não encontrado` }, 404)
      return c.json(await lab.cycleView(cyc))
    } catch (e) {
      return fail(c, e)
    }
  })

  app.get('/api/runs', need('ver'), async (c) => {
    const q = c.req.query()
    const keep = (r: RunRecord) =>
      (!q.product || (r.product ?? r.input?.product) === q.product) &&
      (!q.pairId || r.pairId === q.pairId) &&
      (!q.workId || r.workId === q.workId) &&
      (!q.compareId || r.compareId === q.compareId) &&
      (!q.cycleId || r.cycleId === q.cycleId) &&
      (!q.status || r.status === q.status) &&
      (!q.by || r.by === q.by)
    return c.json((await store.listRuns()).filter(keep).map(summarize))
  })

  app.get('/api/runs/:id', need('ver'), async (c) => {
    const r = await store.getRun(c.req.param('id'))
    return r ? c.json(r) : c.json({ error: `run ${c.req.param('id')} não encontrado` }, 404)
  })
}
