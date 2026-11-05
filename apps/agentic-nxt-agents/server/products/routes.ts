// Feature Produtos: Início (um card por produto) e a página do produto. HYROX não entra
// (não tem gerador). Lê a main dos repos NXT, os trabalhos pela API de Trabalhos e os
// runs gravados pelo Lab; cenários salvos, geração e nota dos runs vêm das APIs do Lab
// (`/api/lab/presets`, `/api/lab/targets`, `POST /api/lab/runs`) e da Qualidade
// (`GET /api/runs/:id/validation`), sempre em processo — sem importar as features.
//
//   GET  /api/products                     inclui o produto que só existe num trabalho
//                                           `novo-produto` ({ status: 'em-andamento', workId })
//   GET  /api/products/:id[?workId=]        produto + cenários (prontos e salvos) + testes
//   POST /api/products/:id/simulate         caminho de um cenário no fluxo
//   POST /api/products/:id/tests/run        "gerar todos": { workId?, semanas?, cycle? } → Lab (com `by`:
//                                           quem disparou — a pessoa ou o assistente)
import type { Hono } from 'hono'
import { PRODUCT_IDS, simulate, type ProductId } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { ttlCache } from '../sync/cache.js'
import { isOpen, worksClient, type WorkRef } from '../sync/works.js'
import { buildProducts, summaryOf, type Product, type ProductBase } from './build.js'
import type { Scenario } from './meta.js'
import { pickWork, readRuns, testRows, type StoredRun } from './tests.js'
import { need } from '../access/access.js'
import { byOf } from '../lab/by.js'

const CACHE_MS = 30_000

/** Item de `GET /api/works` de um trabalho `novo-produto` (a feature Trabalhos põe `newProduct`). */
type NewProductRef = WorkRef & { newProduct?: { name: string; slug: string; modality?: string; baseFamily?: string } }

/** Produto que ainda não existe na main: só no trabalho `novo-produto`. */
type InProgressProduct = {
  id: string
  name: string
  icon: string
  description: string
  appPaths: string[]
  generatorSummary: string
  status: 'em-andamento'
  workId: string
  works: { id: string; title: string; step: number; status: string }[]
}

type Preset = Scenario & { product?: string; source?: 'spec' | 'saved' }
type Target = { kind: 'script' | 'mastra'; id: string }

/** Respostas do preset no shape do cenário (o Lab aceita número/booleano; o fluxo lê texto). */
const toScenario = (p: Preset): Scenario => ({
  id: p.id,
  label: p.label,
  answers: Object.fromEntries(Object.entries(p.answers ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : String(v)])),
  flags: p.flags ?? {},
})

export function register(app: Hono, ctx: AppContext) {
  const cache = ttlCache(CACHE_MS)
  const works = worksClient(app, ctx, cache)
  const token = ctx.cfg?.token
  const call = async (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { 'x-nxtag-token': token } : {}) } })
  const json = async <T>(path: string, init?: RequestInit): Promise<{ status: number; body: T | null }> => {
    const res = await call(path, init).catch(() => null)
    if (!res) return { status: 502, body: null }
    return { status: res.status, body: res.headers.get('content-type')?.includes('application/json') ? ((await res.json().catch(() => null)) as T | null) : null }
  }

  // trabalho `novo-produto` é do produto que está nascendo, não do produto da família base
  const all = () => cache.get('products', async () => buildProducts({ roots: ctx.roots, works: (await works.openWithChanges()).filter(({ work }) => work.kind !== 'novo-produto') }))

  /** Produtos que só existem num trabalho `novo-produto` aberto: "Em andamento", nunca "no ar". */
  const inProgress = async (): Promise<InProgressProduct[]> =>
    ((await works.list()) as NewProductRef[])
      .filter((w): w is NewProductRef & { newProduct: NonNullable<NewProductRef['newProduct']> } => w.kind === 'novo-produto' && isOpen(w) && !!w.newProduct?.slug)
      .map((w) => ({
        id: w.newProduct.slug,
        name: w.newProduct.name,
        icon: '🆕',
        description: `Produto novo${w.newProduct.modality ? ` · ${w.newProduct.modality}` : ''}: nasce no trabalho ${w.id}.`,
        appPaths: [`/plan/${w.newProduct.slug}`],
        generatorSummary: w.newProduct.baseFamily && w.newProduct.baseFamily !== 'nenhuma' ? `a partir de ${w.newProduct.baseFamily}` : 'do zero',
        status: 'em-andamento',
        workId: w.id,
        works: [{ id: w.id, title: w.title, step: w.step, status: w.status ?? 'idle' }],
      }))
  const base = async (id: string) => (PRODUCT_IDS.includes(id as ProductId) ? (await all()).find((p) => p.id === id) : undefined)

  /** Cenários prontos + os salvos pelo "+ cenário" (presets do Lab), sem cache: o novo aparece na hora. */
  const scenariosOf = async (p: ProductBase): Promise<Scenario[]> => {
    const { body } = await json<Preset[]>(`/api/lab/presets?product=${p.id}`)
    const saved = (Array.isArray(body) ? body : []).filter((x) => x.source === 'saved' && x.product === p.id && !p.scenarios.some((s) => s.id === x.id))
    return [...p.scenarios, ...saved.map(toScenario)]
  }

  // nota pela validação da Qualidade; um run validando por vez (o grader é um subprocesso)
  const scoring = new Map<string, Promise<number | null>>()
  const score = (r: StoredRun) => {
    const hit = scoring.get(r.id)
    if (hit) return hit
    const p = json<{ passRate?: number }>(`/api/runs/${encodeURIComponent(r.id)}/validation`)
      .then(({ status, body }) => (status === 200 && typeof body?.passRate === 'number' ? body.passRate : null))
      .finally(() => scoring.delete(r.id))
    scoring.set(r.id, p)
    return p
  }

  const detail = async (p: ProductBase, wanted?: string): Promise<Product> => {
    // trabalhos sem cache: um trabalho aberto agora já entra na comparação
    const [scenarios, runs, list] = await Promise.all([scenariosOf(p), readRuns(ctx.dataDir), works.list()])
    const mine = list.filter((w) => w.product === p.id && isOpen(w)).map((w) => ({ id: w.id, title: w.title, step: w.step, status: w.status ?? 'idle' }))
    const workId = pickWork(p.id, runs, mine.map((w) => w.id), wanted)
    return { ...p, works: mine, scenarios, tests: await testRows(p.id, scenarios, runs, { workId, score }), ...(workId ? { testsWorkId: workId } : {}) }
  }

  app.get('/api/products', need('ver'), async (c) => c.json([...(await all()).map((p) => ({ ...summaryOf(p), status: 'no-ar' as const })), ...(await inProgress())]))

  app.get('/api/products/:id', need('ver'), async (c) => {
    const p = await base(c.req.param('id'))
    return p ? c.json(await detail(p, c.req.query('workId') || undefined)) : c.json({ error: `produto desconhecido: ${c.req.param('id')}` }, 404)
  })

  /** Caminho de um cenário no fluxo do produto: `{ scenario }` (id pronto ou salvo) ou `{ answers, flags }`. */
  app.post('/api/products/:id/simulate', need('ver'), async (c) => {
    const p = await base(c.req.param('id'))
    if (!p) return c.json({ error: `produto desconhecido: ${c.req.param('id')}` }, 404)
    const body = (await c.req.json().catch(() => ({}))) as { scenario?: string; answers?: Record<string, string | string[]>; flags?: { includeWarmup?: boolean; includeMobility?: boolean } }
    const s = body.scenario ? (await scenariosOf(p)).find((x) => x.id === body.scenario) : { answers: body.answers ?? {}, flags: body.flags ?? {} }
    if (!s) return c.json({ error: `cenário desconhecido: ${body.scenario}` }, 404)
    return c.json(simulate(p.flow, s.answers, s.flags))
  })

  /**
   * "Gerar todos": cada cenário vai para o script que o fluxo escolhe para ele (o ramo da
   * simulação) e o Lab roda um lote por script — no ar × trabalho com `workId`, só a
   * main sem. `semanas` escolhe semana(s) do ciclo; `cycle: true` gera o ciclo completo
   * (S1…SN) de cada gerador. Semana fora do ciclo de um gerador é recusada pelo Lab com o
   * motivo (400 se todos recusarem). Devolve já (202); a aba acompanha pelos runs.
   */
  app.post('/api/products/:id/tests/run', need('lab:script'), async (c) => {
    const p = await base(c.req.param('id'))
    if (!p) return c.json({ error: `produto desconhecido: ${c.req.param('id')}` }, 404)
    const body = (await c.req.json().catch(() => ({}))) as { workId?: string; semana?: number; semanas?: number[]; cycle?: boolean; by?: unknown }
    const workId = body.workId || undefined
    // quem disparou (a pessoa ou o assistente) vai para o Lab: só o teste da pessoa conta para validar
    const by = byOf(c, body.by)
    if (workId && !(await works.list()).some((w) => w.id === workId && w.product === p.id && isOpen(w))) return c.json({ error: `trabalho ${workId} não está em andamento em ${p.name}` }, 400)
    const cycle = body.cycle === true
    const semanas = (Array.isArray(body.semanas) && body.semanas.length ? body.semanas : [body.semana ?? 1]).map(Number)
    if (!cycle && semanas.some((s) => !Number.isInteger(s) || s < 1)) return c.json({ error: 'semanas deve ser uma lista de inteiros ≥ 1' }, 400)

    const { body: targets } = await json<Target[]>(`/api/lab/targets?product=${p.id}`)
    const scripts = new Set((targets ?? []).filter((t) => t.kind === 'script').map((t) => t.id))
    const groups = new Map<string, string[]>()
    const skipped: { scenario: string; reason: string }[] = []
    for (const s of await scenariosOf(p)) {
      const script = simulate(p.flow, s.answers, s.flags)
        .path.map((step) => step.split(' · ')[0])
        .find((x) => scripts.has(x))
      if (!script) skipped.push({ scenario: s.id, reason: 'nenhum script gerador no caminho deste cenário' })
      else groups.set(script, [...(groups.get(script) ?? []), s.id])
    }
    if (!groups.size) return c.json({ error: `nenhum cenário de ${p.name} tem script para gerar`, skipped }, 422)

    const runIds: string[] = []
    const cycleIds: string[] = []
    const compareIds: string[] = []
    const errors: string[] = []
    const statuses: number[] = []
    for (const [script, ids] of groups) {
      const req = {
        target: { kind: 'script', id: script },
        source: workId ? { kind: 'worktree', workId } : { kind: 'main' },
        input: { product: p.id, anamnese: {}, semana: semanas[0] },
        batch: { scenarios: ids, semanas: cycle ? [] : semanas, compareWithMain: !!workId, ...(cycle ? { cycle: true } : {}) },
        by,
      }
      const r = await json<{ runIds?: string[]; cycleIds?: string[]; compareId?: string; error?: string }>('/api/lab/runs?wait=0', { method: 'POST', body: JSON.stringify(req) })
      if (r.body?.runIds?.length && r.status < 300) {
        runIds.push(...r.body.runIds)
        cycleIds.push(...(r.body.cycleIds ?? []))
        if (r.body.compareId) compareIds.push(r.body.compareId)
      } else {
        errors.push(`${script}: ${r.body?.error ?? `Lab respondeu ${r.status}`}`)
        statuses.push(r.status)
      }
    }
    if (!runIds.length) return c.json({ error: errors.join('; '), skipped }, statuses.every((s) => s === 400) ? 400 : 422)
    return c.json(
      {
        runIds,
        ...(workId ? { workId } : {}),
        scripts: [...groups.keys()],
        ...(cycle ? { cycleIds } : { semanas }),
        ...(compareIds.length ? { compareIds } : {}),
        skipped,
        ...(errors.length ? { errors } : {}),
      },
      202,
    )
  })
}
