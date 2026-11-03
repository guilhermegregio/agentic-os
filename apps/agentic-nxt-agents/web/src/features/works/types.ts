import type { ProductId, RepoKey } from '~/lib/types'
import type { AttachmentKind } from '~/components/AssistantAttachments'
import type { CopyRepo, ProductRulesDraft, RulesGap, RuleChange } from '../rules/types'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync' | 'regras' | 'novo-produto'
export type WorkStatus = 'working' | 'waiting-human' | 'idle' | 'stale' | 'ready-to-validate' | 'ready-to-ship' | 'published'

/**
 * Passos de um trabalho, em linguagem simples. "Pronto p/ produção" = validado por
 * você, esperando merge + deploy (que o agent não faz). "No ar" = já está na main.
 */
export const WORK_STEPS = ['Pedido', 'Plano', 'Alterando', 'Testando', 'Sua validação', 'Pronto p/ produção', 'No ar'] as const

export type ImpactPlace = 'anamnese' | 'preferencias' | 'resumo' | 'mastra' | 'skill' | 'script' | 'cards'

export type Work = {
  id: string
  title: string
  product: ProductId
  /** 1..7, posição em WORK_STEPS */
  step: number
  /** O pedido como a pessoa escreveu. */
  ask: string
  /** De onde veio o pedido (ex.: `sync:<check-id>`). */
  about?: string
  kind: WorkKind
  repos: RepoKey[]
  status: WorkStatus
  branch: string
  plan: { id: string; vault: string; tasksDone: number; tasksTotal: number }
  updatedAt: string
  lastMessage?: string
  /** Trabalho `novo-produto`: o produto que está nascendo (o `product` é o da família base). */
  newProduct?: { name: string; slug: string; modality?: string; baseFamily?: string }
}

/** Anexo do trabalho (nome, tamanho, tipo), guardado fora dos repos. */
export type WorkAttachment = { n: number; name: string; size: number; kind: AttachmentKind; warnings: string[] }

/** Proposta de mudança de regras do operador (a partir dos anexos): a pessoa aceita ou pede correções. */
export type Proposal = {
  status: 'waiting' | 'proposed' | 'revising' | 'accepted'
  /** `from`: nome de um anexo do trabalho, "pedido" ou "regras atuais"; `summary`: antes → depois. */
  items: { change: RuleChange; from: string; summary: string }[]
  questions: string[]
  at?: string
  acceptedAt?: string
  revisions: { text: string; at: string }[]
}

export type DiffFile = {
  path: string
  insertions: number
  deletions: number
  status: 'M' | 'A' | 'D'
  /** Protótipo (fluxo do trabalho): o que mudou no arquivo, em linguagem simples. */
  summary?: string
}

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
  /** Pedido de permissão do operador (liberar/negar aqui). */
  permission?: { id: string; pending: boolean }
  /** Protótipo: tarefa mecânica entregue a um subagente mais barato (aparece recolhida). */
  delegation?: Delegation
}

/** Tarefa mecânica que o assistente principal delegou (varrer arquivos, rodar `verify`…). */
export type Delegation = { model: 'haiku' | 'sonnet'; task: string; state: 'running' | 'done' | 'failed'; result?: string; seconds?: number }

export type ReadyItem = { id: string; label: string; done: boolean; evidence?: string }

export type WorkDetail = Work & {
  /** Lugares que precisam mudar juntos e se já mudaram neste trabalho. */
  impact: { place: ImpactPlace; label: string; state: 'done' | 'todo' | 'n/a'; note?: string }[]
  tests?: { scenarios: number; better: number; worse: number; same: number }
  /** Só quando pronto p/ produção: o que você precisa mergear e publicar. */
  ship?: { approvedAt: string; approvedBy: string; merges: { repo: RepoKey; branch: string; commits: number }[]; deploySteps: string[] }
  worktrees: Worktree[]
  tasks: PlanTask[]
  session: { id: string; model: string; permissionMode?: PermissionMode; state: 'streaming' | 'idle' | 'waiting'; messages: SessionMessage[] }
  ready: ReadyItem[]
  runs: string[]
  /** Motivos que seguram o trabalho antes de "Sua validação". */
  blockers?: string[]
  /** Trabalho `regras`: o change-set, o checklist de cópias e o rules-parity do worktree. */
  rules?: WorkRules
  attachments?: WorkAttachment[]
  proposal?: Proposal
  /** `novo-produto`: as regras aceitas e as lacunas que ficaram para responder. */
  newProductRules?: { rules: ProductRulesDraft; gaps: RulesGap[] }
  /**
   * Protótipo (plano agentic-nxt-fluxo-do-trabalho, só no mock): investigar → plano para
   * aprovar → alterando → testar. Sem `flow` a tela segue a de hoje.
   */
  flow?: WorkFlow
}

// --- fluxo do trabalho (protótipo; o contrato sai do TB) --------------------------------

export type FlowPhase = 'investigando' | 'plano' | 'alterando' | 'testando'

/** O plano que o assistente manda antes de editar, em linguagem simples. */
export type WorkPlanDoc = {
  status: 'proposed' | 'revising' | 'approved'
  sentAt: string
  approvedAt?: string
  approvedBy?: string
  /** O que muda para o aluno (frases curtas). */
  forStudent: string[]
  why: string
  repos: { repo: RepoKey; why: string }[]
  /** Arquivos que o assistente prevê alterar. */
  files: { repo: RepoKey; path: string; what: string }[]
  howToTest: string[]
  revisions: { text: string; at: string }[]
}

export type WorkFlow = {
  phase: FlowPhase
  /** Investigação: o que ele já leu (sempre nas mains, só leitura). */
  reads?: { repo: RepoKey; files: number }[]
  plan?: WorkPlanDoc
  /** Última escrita num worktree e último teste feito por você (Testar com este trabalho). */
  lastChangeAt?: string
  lastTestAt?: string
}

// --- trabalho `regras` (espelha `server/works/types.ts`) -------------------------------

export type RulesCopyState = {
  copy: 'fonte-unica' | 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'
  repo: CopyRepo
  path: string
  symbol?: string
  what: string
  afterMerge?: boolean
  /** `after-merge`: validador no vault-nxt, atualizado depois do merge (não bloqueia o rules-parity). */
  state: 'done' | 'todo' | 'after-merge'
}

export type RulesGate = { generator: string; ok: boolean; divergent: number; blockers: string[] }

export type WorkRules = {
  generator: string
  changes: RuleChange[]
  mode: 'mudar' | 'consolidar' | 'alinhar'
  hasSource: boolean
  rule?: { name: string; section: string; value: string; copies: string[] }
  divergences?: string[]
  checklist: RulesCopyState[]
  parity: RulesGate[]
}

/** `GET /api/works/:id/rules-diff`: no ar × trabalho, regra a regra, por gerador tocado. */
export type RulesDiff = {
  workId: string
  generators: { generator: string; label: string; origin: { main: 'fonte-unica' | 'script'; work: 'fonte-unica' | 'script' }; rows: { section: string; rule: string; main: string; work: string }[]; error?: string }[]
}

/** Como o assistente decide as permissões: `default` pede tudo, `acceptEdits` só edições liberadas, `auto` decide sozinho. */
export type PermissionMode = 'auto' | 'acceptEdits' | 'default' | 'bypassPermissions'
export type OperatorModel = 'opus' | 'sonnet' | 'haiku'
