// Shapes que a API de Trabalhos devolve: espelham `web/src/features/works/types.ts`
// (mudou lá, muda aqui). `WorkRecord` é o que fica gravado em `DATA_DIR/works.json`.
import type { ProductId, RepoKey } from '@agentic-os/nxt-domain'
import type { CopyItem, RuleChange, RulesWorkMode } from '../rules/types.js'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync' | 'regras'
export type WorkStatus = 'working' | 'waiting-human' | 'idle' | 'stale' | 'ready-to-validate' | 'ready-to-ship' | 'published'
export type ImpactPlace = 'anamnese' | 'preferencias' | 'resumo' | 'mastra' | 'skill' | 'script' | 'cards'

export const WORK_STEPS = ['Pedido', 'Plano', 'Alterando', 'Testando', 'Sua validação', 'Pronto p/ produção', 'No ar'] as const

export type Ship = {
  approvedAt: string
  approvedBy: string
  merges: { repo: RepoKey; branch: string; commits: number }[]
  deploySteps: string[]
}

/**
 * Trabalho `regras` (mudar, consolidar ou alinhar): o change-set e o que o operador
 * precisa para começar. Quem edita é o operador, no worktree; o app nunca salva direto.
 */
export type WorkRules = {
  generator: string
  changes: RuleChange[]
  mode: RulesWorkMode
  /** O gerador tinha fonte única na main quando o trabalho abriu. */
  hasSource: boolean
  /** Alinhar: a regra (texto da tela), o valor de referência e as cópias fora. */
  rule?: { name: string; section: string; value: string; copies: string[] }
  /** Consolidar: cada divergência entre as cópias na main, para perguntar qual valor vale. */
  divergences?: string[]
  /** Consolidar: rascunho do `rules.json` (gerado do script, validado pelo zod) na pasta do trabalho. */
  draft?: string
}

/** Uma cópia do checklist com o estado no worktree. */
export type RulesCopyState = CopyItem & { state: 'done' | 'todo' | 'after-merge' }

/** Paridade (rules-parity) de um gerador tocado, medida no worktree. */
export type RulesGate = { generator: string; ok: boolean; divergent: number; blockers: string[] }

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
  rules?: WorkRules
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
  /** Trabalho `regras`: o change-set, o checklist de cópias e o rules-parity do worktree. */
  rules?: Omit<WorkRules, 'draft'> & { checklist: RulesCopyState[]; parity: RulesGate[] }
}
