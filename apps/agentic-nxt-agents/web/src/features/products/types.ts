import type { ProductId, RepoKey } from '~/lib/types'

/** Respostas de um cenário de teste + add-ons do workflow. */
export type Scenario = {
  id: string
  label: string
  answers: Record<string, string | string[]>
  flags: { includeWarmup?: boolean; includeMobility?: boolean; mobilityMinutes?: 5 | 10 | 15 }
}

export type FlowBranch = {
  label: string
  /** script/skill que roda nesse ramo */
  target: string
  /** chave da resposta → valores que caem neste ramo (vazio = "senão") */
  when: Record<string, string[]>
  touchedBy?: string[]
}

export type FlowNode = {
  id: string
  kind: 'app' | 'n8n' | 'step' | 'branch' | 'addon' | 'output'
  label: string
  description: string
  /** step id do Mastra, workflow do n8n ou componente do app */
  tech: string
  /** repo onde o passo vive */
  repo?: RepoKey
  branches?: FlowBranch[]
  /** add-on: só roda se a flag estiver ligada */
  onlyIf?: 'includeWarmup' | 'includeMobility'
  touchedBy?: string[]
}

export type Flow = { workflow: string; trigger: string; nodes: FlowNode[]; note?: string }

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

export type TestRow = {
  scenario: Scenario
  main: { runId: string; score: number }
  work?: { runId: string; score: number; workId: string }
}

export type ProductSummary = {
  id: ProductId
  name: string
  icon: string
  description: string
  appPaths: string[]
  generatorSummary: string
  publishedAt: string
  health: { questions: number; broken: number; notEditable: number }
  /** Média do pass-rate das skills do produto no grader; null sem avaliação. */
  qualityPassRate: number | null
  works: { id: string; title: string; step: number; status: string }[]
}

export type Product = ProductSummary & {
  flow: Flow
  generators: Generator[]
  scenarios: Scenario[]
  tests: TestRow[]
}
