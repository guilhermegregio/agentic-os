// Shapes que o server devolve ao front (`apps/agentic-nxt-agents/web/src/features/*/types.ts`).
// Mudou aqui, muda lá — e vice-versa.
import type { RepoKey } from './registry.js'

/** Produtos com gerador (HYROX fica de fora: não tem gerador). */
export type ProductId = 'weight-training' | 'strength-runners' | 'running'

// --- Perguntas da anamnese × lugares -----------------------------------------

/** Lugares onde uma pergunta aparece (ou deveria aparecer). */
export type Surface = 'anamnese' | 'resumo' | 'preferencias' | 'mastra' | 'gerador'

export type SurfaceState = 'ok' | 'diff' | 'missing' | 'free' | 'n/a'

export type QuestionOption = { value: string; label: string; description?: string; change?: 'added' | 'removed' }

export type SurfaceCell = {
  state: SurfaceState
  /** Resumo em linguagem simples (o que a pessoa não técnica lê). */
  text: string
  /** Valores aceitos/mostrados naquele lugar, quando é uma lista. */
  values?: string[]
  /** Arquivo/símbolo onde isso vive (detalhe técnico). */
  ref?: string
}

export type QuestionKind = 'single' | 'multi' | 'number' | 'date' | 'boolean'

export type Question = {
  key: string
  section: string
  title: string
  kind: QuestionKind
  options: QuestionOption[]
  surfaces: Record<Surface, SurfaceCell>
  change?: 'added' | 'removed' | 'changed'
}

// --- Fluxo do Mastra -------------------------------------------------------------

export type FlowBranch = {
  label: string
  /** Script que roda nesse ramo. */
  target: string
  /** Chave da resposta → valores que caem neste ramo. */
  when: Record<string, string[]>
  touchedBy?: string[]
}

export type FlowNode = {
  id: string
  kind: 'app' | 'n8n' | 'step' | 'branch' | 'addon' | 'output'
  label: string
  description: string
  /** Step id do Mastra, workflow do n8n ou componente do app. */
  tech: string
  /** Repo onde o passo vive. */
  repo?: RepoKey
  branches?: FlowBranch[]
  /** Add-on: só roda se a flag estiver ligada. */
  onlyIf?: 'includeWarmup' | 'includeMobility'
  touchedBy?: string[]
}

export type Flow = { workflow: string; trigger: string; nodes: FlowNode[]; note?: string }

// --- Checagens técnicas ---------------------------------------------------------

export type DriftCheckId =
  | 'anamnese-vocab'
  | 'preferences-vocab'
  | 'skill-bundle'
  | 'skill-vs-script'
  | 'output-schema'
  | 'verify-paths'
  | 'rules-parity'
  | 'cycle-weeks'

export type DriftCheck = {
  id: DriftCheckId
  title: string
  ok: boolean
  summary: string
  details: string[]
  checkedAt: string
  product?: ProductId
}
