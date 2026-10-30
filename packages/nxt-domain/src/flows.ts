// Como o treino é gerado: do aluno respondendo a anamnese até os cards, passando pelo
// n8n que agenda a semana e pelos steps do workflow Mastra. Os steps saem do parse
// estático da cadeia `.then()`; o roteamento (qual script roda em cada ramo) é declarado
// aqui junto do parser do dispatch real — `routingDrift` acusa quando os dois divergem.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { APP, MASTRA, PRODUCTS } from './products.js'
import type { Roots } from './registry.js'
import { blockAt, constInit, imports, read, readJson, stringMap } from './source.js'
import type { Flow, FlowBranch, FlowNode, ProductId } from './types.js'

// --- roteamento declarado ------------------------------------------------------------

/** Musculação: `nivel` (LEVEL_MAP + sufixo `-lesao` com lesão ativa) → pacote do script. */
export const LIFT_DISPATCH: Record<string, string> = {
  iniciante: 'nxt-lift-beginer-script',
  'iniciante-lesao': 'nxt-lift-beginer-lesao-script',
  intermediario: 'nxt-lift-intermediate-script',
  'intermediario-lesao': 'nxt-lift-intermediate-lesao-script',
  avancado: 'nxt-lift-advanced-script',
  'avancado-lesao': 'nxt-lift-advanced-lesao-script',
}
export const LIFT_LEVEL_MAP: Record<string, string> = { beginner: 'iniciante', intermediate: 'intermediario', advanced: 'avancado' }
/** Força para corredores: um script só, o nível (elite = avançado) muda volume e complexidade. */
export const SR_LEVEL_MAP: Record<string, string> = { beginner: 'iniciante', intermediate: 'intermediario', advanced: 'avancado', elite: 'avancado' }
/** Corrida: um script só, o modo decide a periodização. */
export const RUN_MODES = ['prova', 'continuo']

const LEVEL_LABEL: Record<string, string> = { iniciante: 'Iniciante', intermediario: 'Intermediário', avancado: 'Avançado' }
const MODE_LABEL: Record<string, string> = { prova: 'Modo prova', continuo: 'Evolução contínua' }

/** Add-on → pacote que ele usa. */
const ADDON_TARGETS: Record<string, string> = { includeWarmup: 'nxt-lift-warmup-script', includeMobility: 'nxt-lift-mobility-script' }

interface Router {
  step: string
  label: string
  description: string
  tech: string
  branches: () => FlowBranch[]
}

const ROUTERS: Record<ProductId, Router> = {
  'weight-training': {
    step: 'gerar-treino-script',
    label: 'Escolhe o gerador de musculação',
    description: 'Pelo nível e pela lesão ativa.',
    tech: 'gerar-treino-script · scriptPort.generateBase(nivel)',
    branches: () =>
      Object.entries(LIFT_LEVEL_MAP).flatMap(([skill, nivel]): FlowBranch[] => [
        { label: `${LEVEL_LABEL[nivel]} com lesão`, target: LIFT_DISPATCH[`${nivel}-lesao`], when: { skillLevel: [skill], injury: ['active'] } },
        { label: LEVEL_LABEL[nivel], target: LIFT_DISPATCH[nivel], when: { skillLevel: [skill] } },
      ]),
  },
  'strength-runners': {
    step: 'gerar-treino',
    label: 'Gera a força para corredores',
    description: 'Um gerador só; o nível muda volume e complexidade.',
    tech: 'gerar-treino · nxt-strength-runners-script (LEVEL_MAP)',
    branches: () => {
      const byLevel = new Map<string, string[]>()
      for (const [skill, lvl] of Object.entries(SR_LEVEL_MAP)) byLevel.set(lvl, [...(byLevel.get(lvl) ?? []), skill])
      return [...byLevel].map(([lvl, skills]) => ({
        label: `Nível ${LEVEL_LABEL[lvl].toLowerCase()}${skills.length > 1 ? ` (${skills.slice(1).join(', ')} também)` : ''}`,
        target: `nxt-strength-runners-script · ${lvl}`,
        when: { skillLevel: skills },
      }))
    },
  },
  running: {
    step: 'gerar-treino-running-script',
    label: 'Gera a corrida',
    description: 'Com prova: regressivo até a data, com taper. Sem prova: evolução contínua.',
    tech: 'gerar-treino-running-script · nxt-run-script',
    branches: () => RUN_MODES.map((m) => ({ label: MODE_LABEL[m] ?? m, target: `nxt-run-script · ${m}`, when: { modo: [m] } })),
  },
}

/** Rótulo e texto em linguagem simples dos steps conhecidos. */
const STEP_TEXT: Record<string, [string, string]> = {
  'parse-anamnese': ['Mastra confere as respostas', 'Se uma resposta não for reconhecida, a geração para aqui com erro.'],
  'aplicar-warmup-script': ['Aquecimento', 'Só quando o aquecimento está ligado.'],
  'aplicar-mobility-script': ['Mobilidade', '5, 10 ou 15 minutos no fim da sessão.'],
  'to-json': ['Formata para o app', 'Transforma o treino nos dados que os cards leem.'],
  persist: ['Salva a semana', 'Grava o treino da semana do aluno.'],
}

// --- parse dos workflows ------------------------------------------------------------

export interface WorkflowStep {
  /** Variável na cadeia `.then(x)`. */
  ref: string
  id: string
  /** Texto do `createStep({...})` (para achar add-ons e o que o step chama). */
  body: string
  file: string
}

export interface ParsedWorkflow {
  id: string
  file: string
  exportName: string | null
  steps: WorkflowStep[]
  /** Encadeamentos que o parser não modela (`.branch`, `.parallel`…). */
  unsupported: string[]
}

/** Acha o `createStep` de uma variável no arquivo ou no módulo importado (`./treino-completo`). */
async function stepOf(root: string, dirRel: string, file: string, src: string, ref: string): Promise<WorkflowStep | null> {
  const init = constInit(src, ref)
  if (init?.startsWith('createStep(')) {
    const body = blockAt(init, 0, '(') ?? init
    const id = /\bid:\s*['"]([^'"]+)['"]/.exec(body)?.[1]
    return id ? { ref, id, body, file } : null
  }
  const imp = imports(src).get(ref)
  if (!imp || !imp.from.startsWith('.')) return null
  const rel = `${join(dirRel, imp.from)}.ts`
  const other = await read(root, rel)
  return other ? stepOf(root, dirRel, rel, other, imp.name) : null
}

/** Workflows do Mastra (`createWorkflow({ id })`) com os steps em ordem. */
export async function parseWorkflows(mastraRoot: string): Promise<ParsedWorkflow[]> {
  const dir = join(mastraRoot, MASTRA.workflows)
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.ts')).sort()
  const out: ParsedWorkflow[] = []
  for (const f of files) {
    const rel = `${MASTRA.workflows}/${f}`
    const src = (await read(mastraRoot, rel)) ?? ''
    for (const m of src.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*createWorkflow\(/g)) {
      const call = blockAt(src, m.index + m[0].length - 1, '(') ?? ''
      const id = /\bid:\s*['"]([^'"]+)['"]/.exec(call)?.[1]
      if (!id) continue
      const after = src.slice(m.index + m[0].length - 1 + call.length)
      const chain = after.slice(0, after.indexOf('.commit()') + 1 || after.length)
      const steps: WorkflowStep[] = []
      for (const t of chain.matchAll(/\.then\(\s*(\w+)\s*\)/g)) {
        const s = await stepOf(mastraRoot, MASTRA.workflows, rel, src, t[1])
        if (s) steps.push(s)
      }
      const unsupported = [...chain.matchAll(/\.(branch|parallel|foreach|dowhile|dountil|map)\(/g)].map((x) => x[1])
      out.push({ id, file: rel, exportName: m[1], steps, unsupported })
    }
  }
  return out
}

/** Add-on: step que devolve a entrada intacta quando a flag está desligada. */
const addonFlag = (body: string) => /if\s*\(\s*!\s*inputData\.input\.(includeWarmup|includeMobility)\s*\)/.exec(body)?.[1] as FlowNode['onlyIf'] | undefined

/**
 * Dispatch real da musculação: `GENERATORS` do `microcycle-generator.ts` (nivel →
 * `generate` importado de qual pacote).
 */
export function parseLiftDispatch(src: string): Record<string, string> {
  const gen = constInit(src, 'GENERATORS') ?? ''
  const imp = imports(src)
  const out: Record<string, string> = {}
  for (const m of gen.matchAll(/['"]?([\w-]+)['"]?\s*:\s*\(\w+\)\s*=>\s*\w+\(\s*(\w+)\(/g)) {
    const from = imp.get(m[2])
    if (from) out[m[1]] = from.from
  }
  return out
}

export interface RoutingDrift {
  product: ProductId
  /** `chave: declarado ≠ encontrado` para cada divergência. */
  mismatches: string[]
}

const mapDiff = (what: string, declared: Record<string, string>, found: Record<string, string>) =>
  [...new Set([...Object.keys(declared), ...Object.keys(found)])]
    .filter((k) => declared[k] !== found[k])
    .map((k) => `${what} ${k}: declarado ${declared[k] ?? '—'} ≠ código ${found[k] ?? '—'}`)

/** Compara o roteamento declarado com o código do Mastra em `mastraRoot`. */
export async function routingDrift(product: ProductId, mastraRoot: string): Promise<RoutingDrift> {
  const mismatches: string[] = []
  if (product === 'weight-training') {
    const [gen, mapper] = await Promise.all([read(mastraRoot, MASTRA.generator), read(mastraRoot, MASTRA.wtMapper)])
    mismatches.push(...mapDiff('dispatch', LIFT_DISPATCH, parseLiftDispatch(gen ?? '')))
    mismatches.push(...mapDiff('LEVEL_MAP', LIFT_LEVEL_MAP, stringMap(constInit(mapper ?? '', 'LEVEL_MAP') ?? '')))
    if (mapper && !/`\$\{\w+\}-lesao`/.test(mapper)) mismatches.push('sufixo -lesao: não encontrado no anamnese-mapper')
  } else if (product === 'strength-runners') {
    const mapper = await read(mastraRoot, MASTRA.srMapper)
    mismatches.push(...mapDiff('LEVEL_MAP', SR_LEVEL_MAP, stringMap(constInit(mapper ?? '', 'LEVEL_MAP') ?? '')))
  } else {
    const wf = await read(mastraRoot, PRODUCTS.running.mastra.schemaFile)
    const modo = /modo:\s*z\.enum\(\[([^\]]*)\]\)/.exec(wf ?? '')?.[1]
    const found = modo ? [...modo.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]) : []
    if (found.join() !== RUN_MODES.join()) mismatches.push(`modo: declarado ${RUN_MODES.join('|')} ≠ código ${found.join('|') || '—'}`)
  }
  return { product, mismatches }
}

/** Workflow do n8n que agenda a semana do produto (e o que chama o Mastra, se for outro). */
export async function n8nTrigger(appRoot: string, product: ProductId, exportName?: string | null): Promise<{ name: string | null; calls: string | null }> {
  const spec = PRODUCTS[product]
  const dir = join(appRoot, APP.n8n, spec.n8nDir)
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort()
  let generate: string | null = null
  let calls: string | null = null
  for (const f of files) {
    const wf = await readJson<{ name?: string }>(join(dir, f))
    const name = wf?.name ?? f.replace(/\.json$/, '')
    if (/-microcycle-generate$/.test(name) && !generate) generate = name
    const raw = JSON.stringify(wf ?? {})
    if (!calls && (raw.includes(spec.workflowId) || (exportName && raw.includes(exportName)))) calls = name
  }
  return { name: generate ?? calls, calls: calls && calls !== generate ? calls : null }
}

const APP_FORM: Record<ProductId, string> = {
  'weight-training': 'StudentAnamneseForm (weight-training)',
  'strength-runners': 'StudentAnamneseForm (strength-runners)',
  running: 'RunningAnamneseForm',
}

/** Fluxo de ponta a ponta do produto em `roots` (main ou worktree). */
export async function flow(product: ProductId, roots: Roots): Promise<Flow> {
  const spec = PRODUCTS[product]
  const router = ROUTERS[product]
  const [workflows, drift] = await Promise.all([parseWorkflows(roots.mastra), routingDrift(product, roots.mastra)])
  const wf = workflows.find((w) => w.id === spec.workflowId)
  const trigger = await n8nTrigger(roots.app, product, wf?.exportName)
  const notes: string[] = []
  if (!wf) notes.push(`workflow ${spec.workflowId} não encontrado em ${MASTRA.workflows}`)
  if (wf?.unsupported.length) notes.push(`cadeia usa ${wf.unsupported.join(', ')} — fora do que o parser modela`)
  if (drift.mismatches.length) notes.push(`roteamento declarado divergiu do código: ${drift.mismatches.join('; ')}`)

  const nodes: FlowNode[] = [
    {
      id: 'app',
      kind: 'app',
      label: 'Aluno responde a anamnese',
      description: 'Ou altera depois em Preferências do plano. As respostas ficam em anamneses.answers.',
      tech: `white-label · ${APP_FORM[product]} · /plan/${product}/preferences`,
      repo: 'app',
    },
    {
      id: 'n8n',
      kind: 'n8n',
      label: 'n8n agenda a semana',
      description: 'A cada semana do plano, pede ao Mastra o treino da semana.',
      tech: [trigger.name ?? `n8n · ${spec.n8nDir} (sem workflow de geração)`, trigger.calls ? `via ${trigger.calls}` : ''].filter(Boolean).join(' · '),
      repo: 'app',
    },
  ]
  for (const s of wf?.steps ?? []) {
    const flag = addonFlag(s.body)
    if (s.id === router.step) {
      nodes.push({ id: s.id, kind: 'branch', label: router.label, description: router.description, tech: router.tech, repo: 'mastra', branches: router.branches() })
      continue
    }
    const [label, description] = STEP_TEXT[s.id] ?? [s.id, '']
    nodes.push({
      id: s.id,
      kind: flag ? 'addon' : s.id === 'to-json' || s.id === 'persist' ? 'output' : 'step',
      label,
      description,
      tech: flag ? `${s.id} · ${ADDON_TARGETS[flag]}` : `${s.id} · ${s.file.replace(`${MASTRA.workflows}/`, '')}`,
      repo: 'mastra',
      ...(flag ? { onlyIf: flag } : {}),
    })
  }
  nodes.push({
    id: 'cards',
    kind: 'app',
    label: product === 'running' ? 'Aluno vê os cards de corrida' : 'Aluno vê os cards',
    description: 'Os mesmos cards que aparecem na tela Run.',
    tech: product === 'running' ? 'white-label · RunningWorkoutView' : '@nxt/workouts-core · WorkoutView',
    repo: 'app',
  })
  return { workflow: spec.workflowId, trigger: trigger.name ? `n8n · ${trigger.name}` : 'n8n · (não encontrado)', nodes, ...(notes.length ? { note: notes.join(' · ') } : {}) }
}

export interface Simulation {
  /** Steps do Mastra que rodam, com o ramo trocado pelo script escolhido. */
  path: string[]
  /** Ramo escolhido no passo de roteamento. */
  branch: string | null
  /** Add-ons desligados neste cenário. */
  disabled: string[]
}

/** Caminho de um cenário (respostas + add-ons) num fluxo: primeiro ramo cujo `when` casa. */
export function simulate(f: Flow, answers: Record<string, string | string[]>, flags: { includeWarmup?: boolean; includeMobility?: boolean } = {}): Simulation {
  const path: string[] = []
  const disabled: string[] = []
  let branch: string | null = null
  const has = (k: string, vals: string[]) => {
    const a = answers[k]
    return (Array.isArray(a) ? a : a == null ? [] : [a]).some((v) => vals.includes(v))
  }
  for (const n of f.nodes) {
    if (n.repo !== 'mastra') continue
    if (n.kind === 'branch') {
      const b = n.branches?.find((x) => Object.entries(x.when).every(([k, v]) => has(k, v)))
      branch = b?.label ?? null
      path.push(b?.target ?? n.id)
    } else if (n.onlyIf && !flags[n.onlyIf]) disabled.push(n.id)
    else path.push(n.id)
  }
  return { path, branch, disabled }
}
