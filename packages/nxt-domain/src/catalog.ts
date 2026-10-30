// Catálogo dos 3 repos por fs + parse leve: skills (nxt-training-agents), agents,
// workflows e scripts (nxtapp-vps) e modalidades da anamnese (nxt-app-workout), mais a
// matriz produto × {anamnese, workflow, scripts, skills, agents}.
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { flow, parseWorkflows } from './flows.js'
import { AGENTS, APP, MASTRA, PRODUCT_IDS, PRODUCTS } from './products.js'
import type { Roots } from './registry.js'
import { frontmatter, read, readJson } from './source.js'
import type { ProductId } from './types.js'

const dirs = async (path: string) =>
  (await readdir(path, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort()

export interface Skill {
  name: string
  description: string
  evals: number
  /** Pass-rate médio do grader (`evaluations/<skill>/<base|last>/benchmark.json`). */
  passRate: { last: number | null; base: number | null }
  hasGrader: boolean
}

// Os graders gravam o benchmark em três formatos (skill-creator, agregado e plano).
type Benchmark = {
  run_summary?: { with_skill?: { pass_rate?: { mean?: number } } }
  aggregate?: { pass_rate?: { mean?: number } }
  pass_rate?: number
}
const passRateOf = (b: Benchmark | null) => b?.run_summary?.with_skill?.pass_rate?.mean ?? b?.aggregate?.pass_rate?.mean ?? (typeof b?.pass_rate === 'number' ? b.pass_rate : null)

export async function skills(agentsRoot: string): Promise<Skill[]> {
  const out: Skill[] = []
  for (const name of await dirs(join(agentsRoot, AGENTS.skills))) {
    const md = await read(agentsRoot, `${AGENTS.skills}/${name}/SKILL.md`)
    if (!md) continue
    const fm = frontmatter(md)
    const evals = await readJson<{ evals?: unknown[] }>(join(agentsRoot, AGENTS.skills, name, 'evals', 'evals.json'))
    const [last, base] = await Promise.all(
      ['last', 'base'].map((v) => readJson<Benchmark>(join(agentsRoot, AGENTS.evaluations, fm.name ?? name, v, 'benchmark.json'))),
    )
    out.push({
      name: fm.name ?? name,
      description: fm.description ?? '',
      evals: evals?.evals?.length ?? 0,
      passRate: { last: passRateOf(last), base: passRateOf(base) },
      hasGrader: existsSync(join(agentsRoot, AGENTS.skills, name, 'scripts', 'grade_runs.py')),
    })
  }
  return out
}

export interface MastraAgent {
  /** Nome do export (`inicianteAgent`). */
  export: string
  id: string | null
  skillName: string | null
  kind: string | null
  file: string
}

export async function mastraAgents(mastraRoot: string): Promise<MastraAgent[]> {
  const dir = join(mastraRoot, MASTRA.agents)
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.ts') && !f.startsWith('_')).sort()
  const out: MastraAgent[] = []
  for (const f of files) {
    const src = (await read(mastraRoot, `${MASTRA.agents}/${f}`)) ?? ''
    for (const m of src.matchAll(/export\s+const\s+(\w+)\s*=\s*(?:buildLiftAgent|new\s+Agent)\(\s*\{([\s\S]*?)\}\s*\)/g)) {
      const field = (k: string) => new RegExp(`\\b${k}:\\s*['"]([^'"]+)['"]`).exec(m[2])?.[1] ?? null
      out.push({ export: m[1], id: field('id'), skillName: field('skillName'), kind: field('kind'), file: `${MASTRA.agents}/${f}` })
    }
  }
  return out
}

export interface Script {
  /** Nome do pacote (`nxt-lift-beginer-script`). */
  name: string
  dir: string
  description: string
  /** Skill que ele reimplementa como código ("reimplementa a skill X"). */
  skill: string | null
  hasVerify: boolean
}

export async function scripts(mastraRoot: string): Promise<Script[]> {
  const out: Script[] = []
  for (const d of await dirs(join(mastraRoot, MASTRA.packages))) {
    if (!/^nxt-.*-script$/.test(d)) continue
    const pkg = await readJson<{ name?: string; description?: string }>(join(mastraRoot, MASTRA.packages, d, 'package.json'))
    const description = pkg?.description ?? ''
    out.push({
      name: pkg?.name ?? d,
      dir: `${MASTRA.packages}/${d}`,
      description,
      skill: /reimplementa a skill ([\w-]+)/i.exec(description)?.[1] ?? null,
      hasVerify: existsSync(join(mastraRoot, MASTRA.packages, d, 'scripts', 'verify.ts')),
    })
  }
  return out
}

export interface Modality {
  product: ProductId
  name: string
  /** Fonte das opções da anamnese no anamnese-core. */
  anamnese: string
  /** Pasta do produto no n8n existe? */
  n8n: boolean
}

export async function modalities(appRoot: string): Promise<Modality[]> {
  const domain = [
    (await read(appRoot, 'packages/anamnese-core/src/domain/student-anamnese.ts')) ?? '',
    (await read(appRoot, 'packages/anamnese-core/src/domain/running-anamnese.ts')) ?? '',
  ].join('\n')
  return PRODUCT_IDS.map((id) => {
    const a = PRODUCTS[id].anamnese
    const source = a.form === 'student' ? a.catalog : Object.values(a.optionExports)[0]
    return {
      product: id,
      name: PRODUCTS[id].name,
      anamnese: new RegExp(`export\\s+const\\s+${source}\\b`).test(domain) ? source : `${source} (não encontrado)`,
      n8n: existsSync(join(appRoot, APP.n8n, PRODUCTS[id].n8nDir)),
    }
  })
}

export interface MatrixRow {
  product: ProductId
  anamnese: string
  workflow: string | null
  scripts: string[]
  skills: string[]
  agents: string[]
}

export interface Catalog {
  skills: Skill[]
  agents: MastraAgent[]
  workflows: { id: string; export: string | null; file: string; steps: string[] }[]
  scripts: Script[]
  modalities: Modality[]
  matrix: MatrixRow[]
}

/** Pacote de script citado num alvo de ramo/add-on (`nxt-run-script · prova` → `nxt-run-script`). */
const pkgOf = (target: string) => target.split(' · ')[0]

export async function catalog(roots: Roots): Promise<Catalog> {
  const [sk, ag, wfs, sc, mods] = await Promise.all([skills(roots.agents), mastraAgents(roots.mastra), parseWorkflows(roots.mastra), scripts(roots.mastra), modalities(roots.app)])
  const matrix: MatrixRow[] = []
  for (const m of mods) {
    const f = await flow(m.product, roots)
    const used = new Set<string>()
    for (const n of f.nodes) {
      for (const b of n.branches ?? []) used.add(pkgOf(b.target))
      if (n.onlyIf) used.add(pkgOf(n.tech.split(' · ')[1] ?? ''))
    }
    const pkgs = sc.filter((s) => used.has(s.name))
    const skillNames = pkgs.map((s) => s.skill).filter((s): s is string => !!s && sk.some((x) => x.name === s))
    matrix.push({
      product: m.product,
      anamnese: m.anamnese,
      workflow: wfs.some((w) => w.id === f.workflow) ? f.workflow : null,
      scripts: pkgs.map((s) => s.name),
      skills: skillNames,
      agents: ag.filter((a) => a.skillName && skillNames.includes(a.skillName)).map((a) => a.export),
    })
  }
  return {
    skills: sk,
    agents: ag,
    workflows: wfs.map((w) => ({ id: w.id, export: w.exportName, file: w.file, steps: w.steps.map((s) => s.id) })),
    scripts: sc,
    modalities: mods,
    matrix,
  }
}
