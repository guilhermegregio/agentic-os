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

export type RunStatus = 'running' | 'ok' | 'failed'
export type Verdict = 'melhorou' | 'piorou' | 'igual' | 'diferente' | 'pendente' | 'falhou'

/** Um lado do par: o run e a nota (pass-rate da validação; `null` sem validação). */
export type TestSide = { runId: string; status: RunStatus; score: number | null; semana?: number }

/** Linha da aba "Testar e comparar": todo cenário aparece, com ou sem run. */
export type TestWeek = { semana: number; main?: TestSide; work?: TestSide & { workId: string }; verdict?: Verdict }

export type TestRow = {
  scenario: Scenario
  main?: TestSide
  work?: TestSide & { workId: string }
  verdict?: Verdict
  /** O mesmo lote em várias semanas (semanas escolhidas ou ciclo completo): um par por semana. */
  weeks?: TestWeek[]
  /** Ciclo completo do lado do trabalho (ou da main, sem trabalho). */
  cycleId?: string
}

export type RunTestsResponse = { runIds: string[]; workId?: string; scripts: string[]; skipped: { scenario: string; reason: string }[]; errors?: string[]; semanas?: number[]; cycleIds?: string[] }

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

/** Produto que só existe num trabalho `novo-produto`: "Em andamento", nunca "no ar". */
export type InProgressProduct = {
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

/** `GET /api/products`: os produtos no ar (main) e os que estão nascendo. */
export type ProductListItem = (ProductSummary & { status?: 'no-ar' }) | InProgressProduct

export const isInProgress = (p: ProductListItem): p is InProgressProduct => p.status === 'em-andamento'

export type Product = ProductSummary & {
  flow: Flow
  generators: Generator[]
  scenarios: Scenario[]
  tests: TestRow[]
  /** Trabalho comparado nos testes (o pedido ou o do run de trabalho mais novo). */
  testsWorkId?: string
}
