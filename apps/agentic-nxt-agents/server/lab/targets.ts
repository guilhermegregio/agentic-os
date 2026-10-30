// Alvos de geração por produto, lidos do nxtapp-vps da versão escolhida: pacotes
// `packages/nxt-*-script` (só o gerador) e workflows do Mastra que recebem a anamnese.
import { catalog, type ProductId, type Roots } from '@agentic-os/nxt-domain'
import type { TargetOption } from './types.js'

export const SCRIPT_GROUP = 'só o gerador (script)'
export const MASTRA_GROUP = 'workflow completo (Mastra local)'

const LIFT_LEVEL: Record<string, string> = { beginer: 'iniciante', intermediate: 'intermediário', advanced: 'avançado' }

/** Família do pacote de script: define o adaptador da anamnese no worker. */
export type ScriptFamily = 'lift' | 'strength-runners' | 'running'

export function scriptFamily(pkg: string): ScriptFamily | null {
  if (/^nxt-lift-(beginer|intermediate|advanced)(-lesao)?-script$/.test(pkg)) return 'lift'
  if (pkg === 'nxt-strength-runners-script') return 'strength-runners'
  if (pkg === 'nxt-run-script') return 'running'
  return null // warmup/mobility são pós-processadores, não geradores
}

const FAMILY_PRODUCT: Record<ScriptFamily, ProductId> = { lift: 'weight-training', 'strength-runners': 'strength-runners', running: 'running' }

function scriptLabel(pkg: string): string {
  const m = /^nxt-lift-(\w+?)(-lesao)?-script$/.exec(pkg)
  if (m) return `Script ${LIFT_LEVEL[m[1]] ?? m[1]}${m[2] ? ' com lesão' : ''}`
  if (pkg === 'nxt-strength-runners-script') return 'Script de força para corredores'
  if (pkg === 'nxt-run-script') return 'Script de corrida'
  return pkg
}

/** Workflow que recebe a anamnese crua → produto. `treino-completo` recebe o input já mapeado: fora. */
export function workflowProduct(id: string): ProductId | null {
  const m = /^generate-microcycle-(weight-training|strength-runners|running)-\w+$/.exec(id)
  if (m) return m[1] as ProductId
  if (id === 'treino-from-anamnese') return 'weight-training'
  return null
}

export async function listTargets(roots: Roots): Promise<TargetOption[]> {
  const cat = await catalog(roots)
  const out: TargetOption[] = []
  for (const w of cat.workflows) {
    const product = workflowProduct(w.id)
    if (!product) continue
    const free = /-free$/.test(w.id)
    out.push({
      kind: 'mastra',
      id: w.id,
      label: w.id.startsWith('generate-microcycle-') ? `Workflow completo da semana${free ? '' : ` (${w.id.split('-').at(-1)})`}` : w.id,
      group: MASTRA_GROUP,
      addons: product === 'weight-training',
      product,
      workflowKey: w.export,
      free,
    })
  }
  for (const s of cat.scripts) {
    const family = scriptFamily(s.name)
    if (!family) continue
    out.push({ kind: 'script', id: s.name, label: scriptLabel(s.name), group: SCRIPT_GROUP, addons: family === 'lift', product: FAMILY_PRODUCT[family], dir: s.dir })
  }
  // workflow completo primeiro (é o que o app usa), depois os scripts em ordem de nível
  const order = (t: TargetOption) => (t.kind === 'mastra' ? (t.id.startsWith('generate-') ? 0 : 1) : 2)
  const levels = ['beginer', 'intermediate', 'advanced']
  const lvl = (t: TargetOption) => levels.findIndex((l) => t.id.includes(`-${l}-`))
  const lesao = (t: TargetOption) => Number(t.id.includes('-lesao'))
  return out.sort((a, b) => order(a) - order(b) || lvl(a) - lvl(b) || lesao(a) - lesao(b) || a.id.localeCompare(b.id))
}
