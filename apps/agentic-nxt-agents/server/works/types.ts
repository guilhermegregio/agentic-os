// Shapes que a API de Trabalhos devolve: espelham `web/src/features/works/types.ts`
// (mudou lá, muda aqui). `WorkRecord` é o que fica gravado em `DATA_DIR/works.json`.
import type { ProductId, RepoKey } from '@agentic-os/nxt-domain'
import type { AttachmentKind } from '@agentic-os/nxt-domain'
import type { WorkAttachment } from '../attachments/store.js'
import type { CopyItem, RuleChange, RulesWorkMode } from '../rules/types.js'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync' | 'regras' | 'novo-produto'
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

/** Origem de um item da proposta: nome de um anexo do trabalho, o pedido ou as regras atuais. */
export type ProposalFrom = string

/**
 * Proposta de mudança de regras montada pelo operador a partir dos anexos e do pedido.
 * Nada vai ao worktree antes do aceite: aceitar vira o change-set (`rules.changes`).
 */
export type Proposal = {
  /** `waiting`: o operador ainda não mandou; `revising`: a pessoa pediu correções. */
  status: 'waiting' | 'proposed' | 'revising' | 'accepted'
  items: { change: RuleChange; from: ProposalFrom; summary: string }[]
  questions: string[]
  at?: string
  acceptedAt?: string
  /** Quem aceitou (vai para o `approvedBy` do plano). */
  acceptedBy?: string
  revisions: { text: string; at: string }[]
}

/**
 * Plano do trabalho, em linguagem simples (plano agentic-nxt-fluxo-do-trabalho): o
 * operador manda e para; nada é escrito nem preparado antes de `accepted`, e depois só
 * nos worktrees de `repos`. Regras com anexos e produto novo usam a mesma estrutura
 * (`origin`): o plano deles vem da proposta e das regras aceitas.
 */
export type WorkPlan = {
  status: 'none' | 'proposed' | 'revising' | 'accepted'
  origin: 'plan' | 'proposal' | 'new-product'
  /** O que muda para o aluno (uma frase por linha). */
  change: string[]
  why: string
  repos: RepoKey[]
  /** Motivo de cada repo do plano. */
  repoWhy?: Partial<Record<RepoKey, string>>
  /** Arquivos previstos, por repo. */
  files: { repo: RepoKey; path: string; note: string }[]
  /** Como vai ser testado. */
  test: string[]
  /** Pedidos de ajuste da pessoa, o último por último. */
  revisions: { text: string; at: string }[]
  /** Proposta de regras: as perguntas do operador. */
  questions?: string[]
  proposedAt?: string
  approvedBy?: string
  approvedAt?: string
}

export type StageState = 'done' | 'current' | 'todo'
/** Uma das 7 etapas do trabalho: o fato (feita), o que acontece (atual) ou o que o app cobra (futura). */
export type Stage = { label: string; state: StageState; text: string; at?: string }

/** Etapas derivadas a cada leitura: a atual (1..7) e o texto do topo. */
export type WorkProgress = {
  phase: 'investigando' | 'plano' | 'alterando' | 'testando' | 'validando' | 'pronto' | 'no-ar'
  headline: string
  current: number
  /** Investigação: arquivos lidos por repo, nas mains. */
  reads: { repo: RepoKey; files: number }[]
  stages: Stage[]
}

export const BASE_FAMILIES = ['nxt-lift', 'nxt-strength-runners', 'nxt-run', 'nenhuma'] as const
export type BaseFamily = (typeof BASE_FAMILIES)[number]

/** Lacuna das regras propostas: o campo fica de fora (a tela mostra —) e a pergunta vai para a pessoa. */
export type RulesGap = { field: string; question: string }

/** Regras propostas de um produto novo: o `ProductRules` com tudo opcional. */
export type ProductRulesDraft = Record<string, unknown>

/** Produto novo: rascunho (sem worktree) e, depois do aceite, o trabalho `novo-produto`. */
export type NewProduct = {
  text: string
  name?: string
  slug?: string
  modality?: string
  baseFamily?: BaseFamily
  recognized?: { name: string; recognized: string[]; unrecognized: string[] }[]
  rules?: ProductRulesDraft
  gaps: RulesGap[]
  /** O operador mandou as regras e a pessoa pediu correções depois. */
  revising?: boolean
  acceptedAt?: string
  /** Cópia das regras aceitas na pasta do trabalho (fora dos repos). */
  rulesFile?: string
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
  /** Anexos presos ao trabalho (em `DATA_DIR/works/<id>/attachments/`, nunca num repo). */
  attachments?: WorkAttachment[]
  /** Trabalho `regras` aberto com anexos: a proposta do operador, revisada pela pessoa. */
  proposal?: Proposal
  /** Plano do operador (sem ele, `planOf` deriva da proposta/produto novo ou é `none`). */
  plan?: Omit<WorkPlan, 'origin'> & { origin?: 'plan' }
  /** Rascunho de produto novo: não aparece em Trabalhos nem no Início e não tem worktree. */
  draft?: boolean
  /** Rascunho ou trabalho `novo-produto`. */
  newProduct?: NewProduct
  ship?: Ship
  publishedAt?: string
  /** Escolhas da pessoa para a conversa deste trabalho (valem também nas sessões novas). */
  operatorConfig?: OperatorConfig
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
  /** Trabalho `novo-produto`: o produto que está nascendo. */
  newProduct?: { name: string; slug: string; modality?: string; baseFamily?: BaseFamily }
}

/** Anexo no detalhe do trabalho (sem caminho). */
export type AttachmentView = { n: number; name: string; size: number; kind: AttachmentKind; warnings: string[] }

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
  role: 'user' | 'operator' | 'tool' | 'guard' | 'delegation'
  text: string
  at: string
  tool?: string
  /** Pedido de permissão pendente (o operador espera você liberar ou negar). */
  permission?: { id: string; pending: boolean }
  /** `role: 'delegation'`: tarefa mecânica entregue a um subagente mais barato (aparece recolhida). */
  delegation?: SessionDelegation
}

/** O que a conversa mostra de uma delegação: modelo, tarefa, estado e (no fim) resultado e tempo. */
export type SessionDelegation = {
  model: string
  task: string
  state: 'running' | 'done' | 'failed'
  result?: string
  durationMs?: number
  /** `durationMs` arredondado (o que o bloco mostra). */
  seconds?: number
  ok?: boolean
}

export type ReadyItem = { id: string; label: string; done: boolean; evidence?: string }

export type Impact = { place: ImpactPlace; label: string; state: 'done' | 'todo' | 'n/a'; note?: string }

export type WorkDetail = Work & {
  impact: Impact[]
  tests?: { scenarios: number; better: number; worse: number; same: number }
  ship?: Ship
  worktrees: Worktree[]
  tasks: PlanTask[]
  session: { id: string; model: string; permissionMode: import('../boot/config.js').OperatorPermissionMode; state: 'streaming' | 'idle' | 'waiting'; messages: SessionMessage[] }
  ready: ReadyItem[]
  runs: string[]
  /** Motivos que seguram o trabalho antes de "Sua validação" (linguagem simples). */
  blockers: string[]
  /** Trabalho `regras`: o change-set, o checklist de cópias e o rules-parity do worktree. */
  rules?: Omit<WorkRules, 'draft'> & { checklist: RulesCopyState[]; parity: RulesGate[] }
  attachments?: AttachmentView[]
  proposal?: Proposal
  /** O plano para aprovar (sempre presente; `status: 'none'` antes de o operador mandar). */
  workPlan: WorkPlan
  /** As 7 etapas do fluxo (Investigar … No ar) com o texto de cada uma. */
  progress: WorkProgress
  /** Última alteração nos worktrees: o commit ou arquivo não commitado mais recente. */
  lastChangeAt?: string
  /** Seu último teste com este trabalho (cenário gerado por uma pessoa na tela Testar; o assistente não conta). */
  lastHumanTestAt?: string
  /** Tela Testar do produto já apontada para o trabalho (no ar × este trabalho). */
  testLink: string
  /** `novo-produto`: as regras aceitas e as lacunas que ficaram. */
  newProductRules?: { rules: ProductRulesDraft; gaps: RulesGap[] }
}

/** `GET /api/products/drafts/:id`: o rascunho de produto novo para a tela do assistente. */
export type DraftView = {
  id: string
  state: 'reading' | 'proposed' | 'revising' | 'accepted'
  text: string
  name?: string
  slug?: string
  modality?: string
  baseFamily?: BaseFamily
  attachments: AttachmentView[]
  recognized: { name: string; recognized: string[]; unrecognized: string[] }[]
  rules?: ProductRulesDraft
  gaps: RulesGap[]
  /** Falas do assistente do rascunho (e da pessoa), para a tela mostrar o que ele pergunta. */
  messages: SessionMessage[]
  session: 'streaming' | 'idle' | 'waiting'
  workId?: string
}

/** Modelos que a pessoa escolhe na conversa (alias do Claude Code). */
export const OPERATOR_MODELS = ['opus', 'sonnet', 'haiku'] as const
export type OperatorModel = (typeof OPERATOR_MODELS)[number]
export interface OperatorConfig {
  permissionMode?: import('../boot/config.js').OperatorPermissionMode
  model?: OperatorModel
}
