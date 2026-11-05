import type { ProductId, RepoKey } from '~/lib/types'
import type { AttachmentKind } from '~/components/AssistantAttachments'
import type { CopyRepo, ProductRulesDraft, RulesGap, RuleChange } from '../rules/types'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync' | 'regras' | 'novo-produto'
export type WorkStatus = 'working' | 'waiting-human' | 'idle' | 'stale' | 'ready-to-validate' | 'ready-to-ship' | 'published'

/**
 * Passos de um trabalho, em linguagem simples. "Pronto p/ produção" = validado por
 * você, esperando merge + deploy (que o agent não faz). "No ar" = já está na main.
 */
export const WORK_STEPS = ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar'] as const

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
  role: 'user' | 'operator' | 'tool' | 'guard' | 'delegation'
  text: string
  at: string
  tool?: string
  /** Pedido de permissão do operador (liberar/negar aqui). */
  permission?: { id: string; pending: boolean }
  /** `role: 'delegation'`: tarefa mecânica entregue a um subagente mais barato (aparece recolhida). */
  delegation?: Delegation
}

/** Tarefa mecânica que o assistente principal delegou (varrer arquivos, rodar `verify`…). */
export type Delegation = {
  /** Alias do modelo do subagente (`haiku`, `sonnet`…). */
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
  /** O plano para aprovar (sempre presente; `status: 'none'` antes de o assistente mandar). */
  workPlan: WorkPlan
  /** As 7 etapas do trabalho (Investigar … No ar) com o texto de cada uma. */
  progress: WorkProgress
  /** Última alteração nos worktrees (commit ou arquivo não commitado mais recente). */
  lastChangeAt?: string
  /** Seu último teste com este trabalho (gerado por uma pessoa na tela Testar; o assistente não conta). */
  lastHumanTestAt?: string
  /** Tela Testar do produto já apontada para o trabalho (no ar × este trabalho). */
  testLink: string
}

// --- fluxo do trabalho (espelha `server/works/types.ts`) ------------------------------

/**
 * Plano do trabalho, em linguagem simples: o assistente manda e para; nada é escrito
 * antes de `accepted`. Regras com anexos (`proposal`) e produto novo usam a mesma estrutura.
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
  questions?: string[]
  proposedAt?: string
  approvedBy?: string
  approvedAt?: string
}

export type StageState = 'done' | 'current' | 'todo'
/** Uma das 7 etapas: o fato (feita), o que acontece (atual) ou o que o app cobra (futura). */
export type Stage = { label: string; state: StageState; text: string; at?: string }

export type FlowPhase = 'investigando' | 'plano' | 'alterando' | 'testando' | 'validando' | 'pronto' | 'no-ar'

export type WorkProgress = {
  phase: FlowPhase
  headline: string
  /** 1..7 (8 = tudo feito). */
  current: number
  /** Investigação: arquivos lidos por repo, nas mains. */
  reads: { repo: RepoKey; files: number }[]
  stages: Stage[]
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
