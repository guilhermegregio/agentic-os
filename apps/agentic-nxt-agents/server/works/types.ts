// Shapes que a API de Trabalhos devolve: espelham `web/src/features/works/types.ts`
// (mudou lá, muda aqui). `WorkRecord` é o que fica gravado em `DATA_DIR/works.json`.
import type { ProductId, RepoKey } from '@agentic-os/nxt-domain'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync'
export type WorkStatus = 'working' | 'waiting-human' | 'idle' | 'stale' | 'ready-to-validate' | 'ready-to-ship' | 'published'
export type ImpactPlace = 'anamnese' | 'preferencias' | 'resumo' | 'mastra' | 'skill' | 'script' | 'cards'

export const WORK_STEPS = ['Pedido', 'Plano', 'Alterando', 'Testando', 'Sua validação', 'Pronto p/ produção', 'No ar'] as const

export type Ship = {
  approvedAt: string
  approvedBy: string
  merges: { repo: RepoKey; branch: string; commits: number }[]
  deploySteps: string[]
}

/** O que o app grava; o resto (passo, status, impacto, checklist) é derivado a cada leitura. */
export type WorkRecord = {
  id: string
  title: string
  product: ProductId
  ask: string
  /** Contexto de onde o pedido saiu ("sobre: pergunta X"), quando veio de uma tela. */
  about?: string
  kind: WorkKind
  /** Repos que o trabalho toca = onde há worktree na branch dele. */
  repos: RepoKey[]
  branch: string
  kbPlan: { vault: string; slug: string }
  worktrees: { repo: RepoKey; path: string }[]
  /** Sessões do operador, a mais recente por último. */
  sessions: string[]
  runs: string[]
  ship?: Ship
  publishedAt?: string
  closedAt?: string
  createdAt: string
  updatedAt: string
}

export type Work = {
  id: string
  title: string
  product: ProductId
  step: number
  ask: string
  /** De onde veio o pedido (ex.: `sync:<check-id>` da feature Sync). */
  about?: string
  kind: WorkKind
  repos: RepoKey[]
  status: WorkStatus
  branch: string
  plan: { id: string; vault: string; tasksDone: number; tasksTotal: number }
  updatedAt: string
  lastMessage?: string
}

export type DiffFile = { path: string; insertions: number; deletions: number; status: 'M' | 'A' | 'D' }

export type Worktree = {
  repo: RepoKey
  path: string
  branch: string
  base: string
  ahead: number
  behind: number
  dirty: number
  diff: { files: number; insertions: number; deletions: number; top: DiffFile[] }
}

export type PlanTask = { id: string; title: string; status: 'todo' | 'doing' | 'done' | 'blocked'; gate?: 'human' }

export type SessionMessage = {
  id: string
  role: 'user' | 'operator' | 'tool' | 'guard'
  text: string
  at: string
  tool?: string
  /** Pedido de permissão pendente (o operador espera você liberar ou negar). */
  permission?: { id: string; pending: boolean }
}

export type ReadyItem = { id: string; label: string; done: boolean; evidence?: string }

export type Impact = { place: ImpactPlace; label: string; state: 'done' | 'todo' | 'n/a'; note?: string }

export type WorkDetail = Work & {
  impact: Impact[]
  tests?: { scenarios: number; better: number; worse: number; same: number }
  ship?: Ship
  worktrees: Worktree[]
  tasks: PlanTask[]
  session: { id: string; model: string; state: 'streaming' | 'idle' | 'waiting'; messages: SessionMessage[] }
  ready: ReadyItem[]
  runs: string[]
  /** Motivos que seguram o trabalho antes de "Sua validação" (linguagem simples). */
  blockers: string[]
}
