// Visão por produto: resumo do Início (no ar desde, saúde das perguntas, qualidade e
// trabalhos com passo) e a página do produto (fluxo com o que cada trabalho altera,
// geradores com sha no ar, cenários e testes no ar × trabalho).
import { dirname } from 'node:path'
import { catalog, flow, PRODUCT_IDS, PRODUCTS, questions, questionsHealth, snapshot, type Catalog, type Flow, type FlowNode, type ProductId, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { lastCommit } from '../sync/git.js'
import { questionPaths } from '../sync/questions.js'
import { touches, type WorkChanges, type WorkRef } from '../sync/works.js'
import { appPaths, DESCRIPTIONS, prettyGenerator, SCENARIOS, type Scenario } from './meta.js'
import type { TestRow } from './tests.js'

export type Generator = {
  id: string
  kind: 'skill' | 'script' | 'agent' | 'workflow'
  label: string
  repo: 'agents' | 'mastra'
  publishedSha: string
  publishedAt: string
  workId?: string
  passRate?: number
}

export type ProductSummary = {
  id: ProductId
  name: string
  icon: string
  description: string
  appPaths: string[]
  generatorSummary: string
  /** Data do último commit relevante para o produto na main dos 3 repos. */
  publishedAt: string
  health: { questions: number; broken: number; notEditable: number }
  /** Média do pass-rate das skills do produto no grader; null sem avaliação. */
  qualityPassRate: number | null
  works: { id: string; title: string; step: number; status: string }[]
}

/** O que fica em cache (main dos repos + trabalhos); cenários salvos e testes entram a cada leitura. */
export type ProductBase = ProductSummary & { flow: Flow; generators: Generator[]; scenarios: Scenario[] }
export type Product = ProductBase & { tests: TestRow[]; testsWorkId?: string }

type Touch = { repo: RepoKey; paths: string[] }
type OpenWork = { work: WorkRef; changes: WorkChanges }

export interface BuildDeps {
  roots: Roots
  works: OpenWork[]
}

const pkgOf = (target: string) => target.split(' · ')[0]
const touchedBy = (works: OpenWork[], spots: Touch[]) => works.filter(({ changes }) => spots.some((t) => touches(changes, t.repo, t.paths))).map(({ work }) => work.id)
const withTouched = <T extends object>(x: T, ids: string[]): T => (ids.length ? { ...x, touchedBy: ids } : x)

/** Onde mora cada pacote de script e a skill que ele reimplementa. */
function scriptSpots(cat: Catalog, pkg: string): Touch[] {
  const s = cat.scripts.find((x) => x.name === pkg)
  if (!s) return []
  return [{ repo: 'mastra', paths: [s.dir] }, ...(s.skill ? [{ repo: 'agents' as const, paths: [`skills/${s.skill}`] }] : [])]
}

/** Arquivos por trás de cada passo do fluxo — para marcar "em alteração" com o trabalho que mexe neles. */
function nodeSpots(n: FlowNode, product: ProductId, cat: Catalog, wfFile: string | null): Touch[] {
  const q = questionPaths(product)
  const wfDir = wfFile ? dirname(wfFile) : null
  if (n.id === 'app') return [{ repo: 'app', paths: q.app }]
  if (n.id === 'cards') return [{ repo: 'app', paths: ['packages/workouts-core'] }]
  if (n.kind === 'n8n') return [{ repo: 'app', paths: [`apps/n8n-workflows/workflows/${PRODUCTS[product].n8nDir}`] }]
  const spots: Touch[] = wfFile ? [{ repo: 'mastra', paths: [wfFile] }] : []
  if (n.id === 'parse-anamnese') spots.push({ repo: 'mastra', paths: q.mastra })
  if (n.onlyIf) spots.push(...scriptSpots(cat, pkgOf(n.tech.split(' · ')[1] ?? '')))
  // passo que vive em outro módulo do workflow (`to-json · treino-completo.ts`)
  const mod = /·\s*([\w.-]+\.ts)\b/.exec(n.tech)?.[1]
  if (mod && wfDir && n.kind !== 'branch') spots.push({ repo: 'mastra', paths: [`${wfDir}/${mod}`] })
  return spots
}

function annotateFlow(f: Flow, product: ProductId, cat: Catalog, works: OpenWork[]): Flow {
  const wfFile = cat.workflows.find((w) => w.id === f.workflow)?.file ?? null
  return {
    ...f,
    nodes: f.nodes.map((n) =>
      withTouched(
        n.branches ? { ...n, branches: n.branches.map((b) => withTouched(b, touchedBy(works, scriptSpots(cat, pkgOf(b.target))))) } : n,
        touchedBy(works, nodeSpots(n, product, cat, wfFile)),
      ),
    ),
  }
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

async function generators(product: ProductId, cat: Catalog, roots: Roots, works: OpenWork[]): Promise<Generator[]> {
  const row = cat.matrix.find((m) => m.product === product)
  if (!row) return []
  const skillRate = (name: string | null) => cat.skills.find((s) => s.name === name)?.passRate.last ?? undefined
  const items: { id: string; kind: Generator['kind']; label: string; spot: Touch; passRate?: number }[] = [
    ...row.scripts.map((name) => {
      const s = cat.scripts.find((x) => x.name === name)!
      return { id: name, kind: 'script' as const, label: `Script ${prettyGenerator(name)}`, spot: { repo: 'mastra' as const, paths: [s.dir] }, passRate: skillRate(s.skill) }
    }),
    ...row.skills.map((name) => ({ id: name, kind: 'skill' as const, label: `Skill ${prettyGenerator(name)} (regras)`, spot: { repo: 'agents' as const, paths: [`skills/${name}`] }, passRate: skillRate(name) })),
  ]
  const wf = cat.workflows.find((w) => w.id === row.workflow)
  if (wf) items.push({ id: wf.id, kind: 'workflow', label: 'Workflow da semana', spot: { repo: 'mastra', paths: [wf.file] } })

  return Promise.all(
    items.map(async (g) => {
      const repo = g.spot.repo as Generator['repo']
      const c = (await lastCommit(roots[repo], g.spot.paths)) ?? (await lastCommit(roots[repo]))
      const workId = touchedBy(works, [g.spot])[0]
      return {
        id: g.id,
        kind: g.kind,
        label: g.label,
        repo,
        publishedSha: c?.sha ?? '—',
        publishedAt: c?.at ?? '',
        ...(workId ? { workId } : {}),
        ...(g.passRate != null ? { passRate: g.passRate } : {}),
      }
    }),
  )
}

function generatorSummary(product: ProductId, cat: Catalog, f: Flow): string {
  const row = cat.matrix.find((m) => m.product === product)
  if (!row) return 'sem gerador'
  const addons = f.nodes.filter((n) => n.onlyIf)
  const addonPkgs = addons.map((n) => pkgOf(n.tech.split(' · ')[1] ?? ''))
  const base = row.scripts.filter((s) => !addonPkgs.includes(s)).length
  return [`${base} script${base === 1 ? '' : 's'}`, ...addons.map((n) => n.label.toLowerCase())].join(' + ') + (row.skills.length ? ` · ${row.skills.length} skill${row.skills.length === 1 ? '' : 's'}` : '')
}

/** Data do último commit na main que tocou algo do produto (perguntas, n8n, workflow, scripts, skills). */
async function publishedAt(product: ProductId, cat: Catalog, roots: Roots): Promise<string> {
  const row = cat.matrix.find((m) => m.product === product)
  const q = questionPaths(product)
  const wf = cat.workflows.find((w) => w.id === row?.workflow)
  const spots: Touch[] = [
    { repo: 'app', paths: [...q.app, `apps/n8n-workflows/workflows/${PRODUCTS[product].n8nDir}`] },
    { repo: 'mastra', paths: [...q.mastra, ...(wf ? [wf.file] : []), ...cat.scripts.filter((s) => row?.scripts.includes(s.name)).map((s) => s.dir)] },
    ...(row?.skills.length ? [{ repo: 'agents' as const, paths: row.skills.map((s) => `skills/${s}`) }] : []),
  ]
  const dates = (await Promise.all(spots.map((s) => lastCommit(roots[s.repo], s.paths)))).map((c) => c?.at ?? '')
  return dates.sort().pop() ?? ''
}

/** Os 3 produtos a partir da main (`roots`), com os trabalhos em aberto. */
export async function buildProducts(deps: BuildDeps): Promise<ProductBase[]> {
  const { roots, works } = deps
  const [cat, snap] = await Promise.all([catalog(roots), snapshot(roots)])
  return Promise.all(
    PRODUCT_IDS.map(async (id): Promise<ProductBase> => {
      const spec = PRODUCTS[id]
      const [f, qs, gens, at] = await Promise.all([flow(id, roots), questions(id, roots, { snapshot: snap }), generators(id, cat, roots, works), publishedAt(id, cat, roots)])
      const row = cat.matrix.find((m) => m.product === id)
      const rates = (row?.skills ?? []).map((s) => cat.skills.find((x) => x.name === s)?.passRate.last).filter((v): v is number => v != null)
      return {
        id,
        name: spec.name,
        icon: spec.icon,
        description: DESCRIPTIONS[id],
        appPaths: appPaths(id),
        generatorSummary: generatorSummary(id, cat, f),
        publishedAt: at,
        health: questionsHealth(qs),
        qualityPassRate: mean(rates),
        works: works.filter(({ work }) => work.product === id).map(({ work }) => ({ id: work.id, title: work.title, step: work.step, status: work.status ?? 'idle' })),
        flow: annotateFlow(f, id, cat, works),
        generators: gens,
        scenarios: SCENARIOS[id],
      }
    }),
  )
}

export const summaryOf = ({ flow: _f, generators: _g, scenarios: _s, ...summary }: ProductBase): ProductSummary => summary
