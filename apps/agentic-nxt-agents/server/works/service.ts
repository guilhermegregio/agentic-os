import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentSession, UiEvent } from '@agentic-os/agent-runtime'
import { GENERATORS, PRODUCT_IDS, REPO_KEYS, REPO_NAMES, resolveRoots, type ProductId, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { AttachmentError } from '@agentic-os/nxt-domain'
import { attachToWork, attachmentsBlock, checkStaged, type StagedMeta, type WorkAttachment } from '../attachments/store.js'
import { liveOperator, messagesFromEvents, guardDenials, lastOperatorText, startOperator, workHome, type OperatorDeps } from '../operator/session.js'
import { describeChange } from '../rules/changes.js'
import { newProductBrief, playbookPath } from './drafts.js'
import { checkProposal, defaultRulesCheck, proposalBrief, type ProposalInput, type RulesCheckFn } from './proposal.js'
import { commitsAhead, git, isMerged, lastChangeOf, mainStatus, worktreeInfo, worktreeOn } from './git.js'
import { filesImpact, pairing as defaultPairing, type PairingInput } from './impact.js'
import { inferKind, inferProduct, slugOf, titleOf } from './infer.js'
import { checklistState, defaultRulesGate, rulesBrief, rulesCopies, type RulesGateFn } from './rules.js'
import { checkPlan, PLAN_FIRST, planOf, progressOf, readsOf, type PlanInput } from './plan.js'
import { deriveStep, fallbackMessage, type KbTaskLike } from './steps.js'
import { NEED_TEST, TESTED_ID, testedAfterChange, testLinkOf } from './testing.js'
import type { WorkStore } from './store.js'
import type { OperatorPermissionMode } from '../boot/config.js'
import type { Impact, OperatorConfig, Proposal, RulesGate, SessionMessage, Ship, Work, WorkDetail, WorkKind, WorkPlan, WorkRecord, WorkRules } from './types.js'

/** Item da lista com `need`: a frase do "Precisa de você" (o que falta do seu lado). */
export type WorkListItem = Work & { need?: string }

/** Perguntas no fim da última fala do operador ("…? …?"), sem o resto do texto. */
function pendingQuestion(messages: SessionMessage[]): string | undefined {
  const last = messages.filter((m) => m.role === 'operator').at(-1)?.text.trim()
  if (!last?.endsWith('?')) return undefined
  const sentences = last.split(/(?<=[.!?:])\s+|\n+/).filter(Boolean)
  const tail: string[] = []
  for (let i = sentences.length - 1; i >= 0 && sentences[i].trim().endsWith('?'); i--) tail.unshift(sentences[i].trim())
  const q = tail.join(' ')
  return q.length > 220 ? `${q.slice(0, 219)}…` : q
}

/**
 * O que falta do seu lado, em linguagem simples, a partir do passo e do checklist (não da
 * última fala crua): permissão ou pergunta pendente do operador, ou o resumo do que já
 * fechou para você validar. `undefined` quando não depende de você.
 */
export function needOf(d: WorkDetail): string | undefined {
  const permission = d.session.messages.filter((m) => m.permission?.pending).at(-1)
  if (permission) return `O assistente pede permissão: ${permission.text.replace(/^pede permissão:\s*/, '')}`
  if (d.workPlan?.origin === 'plan' && d.workPlan.status === 'proposed') {
    const n = d.workPlan.change.length
    return `Plano pronto para você aprovar: ${n} ${n === 1 ? 'mudança' : 'mudanças'} para o aluno em ${d.workPlan.repos.map((r) => REPO_NAMES[r]).join(' e ')}`
  }
  if (d.proposal?.status === 'proposed') {
    const q = d.proposal.questions.length
    return `Proposta de mudança pronta para você revisar: ${d.proposal.items.length} ${d.proposal.items.length === 1 ? 'item' : 'itens'}${q ? ` e ${q} ${q === 1 ? 'pergunta' : 'perguntas'}` : ''}`
  }
  if (d.status === 'waiting-human') {
    const q = pendingQuestion(d.session.messages)
    return q ? `O assistente pergunta: ${q}` : 'O assistente está esperando sua resposta.'
  }
  if (d.status !== 'ready-to-validate') return undefined
  const done = d.ready.filter((r) => r.done).length
  const parts = [`checklist ${done}/${d.ready.length}`]
  if (d.plan.tasksTotal) parts.push(`tasks ${d.plan.tasksDone}/${d.plan.tasksTotal}`)
  if (d.tests?.scenarios) parts.push(`cenários: ${d.tests.better} melhorou, ${d.tests.worse} piorou, ${d.tests.same} igual`)
  const places = [...new Set(d.impact.filter((i) => i.state === 'done').map((i) => i.label.split(':')[0].toLowerCase()))]
  if (places.length) parts.push(`muda ${places.join(', ')}`)
  return `Pronto para você validar: ${parts.join(' · ')}`
}

/** Erro com status HTTP e texto em linguagem simples. */
export class WorkError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 500,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

export interface PlanLike {
  vault: string
  slug: string
  status: string
  tasks: KbTaskLike[]
}

export interface WorksDeps {
  store: WorkStore
  operator: OperatorDeps
  /** Main dos repos NXT. */
  roots: Roots
  kbVault: string
  /** Quem valida (vai para `ship.approvedBy`). */
  operatorName: string
  plans: () => Promise<PlanLike[]>
  activity: (vault: string, slug: string) => Promise<string | undefined>
  kbDev: (args: string[]) => Promise<{ ok: boolean; output: string }>
  readEvents: (sessionId: string) => Promise<UiEvent[]>
  worktrees: {
    create(input: { repoPath: string; branch: string; base?: string; existing?: boolean; install?: boolean }): Promise<{ path: string }>
    remove(repoPath: string, path: string, opts?: { force?: boolean; deleteBranch?: boolean }): Promise<unknown>
  }
  /** `pnpm install` nos worktrees novos (default true). */
  install?: boolean
  pairing?: (i: PairingInput) => Promise<{ impact: Impact[]; blockers: string[] }>
  /** rules-parity dos geradores tocados numa raiz (trabalho `regras`); default: o leitor do nxt-domain sem o vault. */
  rulesGate?: RulesGateFn
  /** Regra da main + catálogo para validar a proposta do operador; default: o leitor do nxt-domain. */
  rulesCheck?: RulesCheckFn
  /** Caminho do playbook de produto novo (default: no vault-nxt). */
  playbook?: string
  /**
   * Seu último teste com o trabalho: cenário gerado no worktree por uma pessoa (`by: 'human'`),
   * lido dos runs do Lab. Sem isto, nenhum teste conta.
   */
  humanTests?: (workId: string) => Promise<string | undefined>
}

/**
 * Corpo do `POST /api/works`: o do "pedir ajuste" (`product?, about?, text, workId?`) e o
 * superset da feature Sync (T06): `title`, `kind`, `repos` (sugestão ao operador — os
 * worktrees continuam sendo criados no preparo) e `context` (detalhe técnico do problema).
 */
export interface AskInput {
  product?: ProductId
  about?: string
  text: string
  workId?: string
  title?: string
  kind?: WorkKind
  repos?: string[]
  context?: string
  /**
   * Só `kind: 'regras'` (feature Regras, depois de validar contra a main): o change-set e
   * o modo. `draftJson` (consolidar) é o rascunho do `rules.json`, gravado na pasta do
   * trabalho — nunca num repo.
   */
  rules?: Omit<WorkRules, 'draft'> & { draftJson?: unknown }
  /** Ids do staging (`POST /api/attachments`): presos ao trabalho e listados ao operador. */
  attachments?: unknown
}

const KINDS: WorkKind[] = ['novo-agent', 'atualizar-agent', 'anamnese', 'skill→script', 'sync', 'regras']
const RULE_MODES = ['mudar', 'consolidar', 'alinhar']

/** Corpo `rules` do pedido: gerador conhecido, modo e lista de mudanças. */
function checkRules(kind: WorkKind | undefined, rules: AskInput['rules']): void {
  if (kind !== 'regras') {
    if (rules) throw new WorkError(400, 'rules só vale para trabalho do tipo regras')
    return
  }
  if (!rules || typeof rules !== 'object') throw new WorkError(400, 'trabalho de regras precisa de rules: { generator, changes, mode }')
  if (!GENERATORS.some((g) => g.id === rules.generator)) throw new WorkError(400, `gerador desconhecido: ${String(rules.generator)}`)
  if (!RULE_MODES.includes(rules.mode)) throw new WorkError(400, `modo desconhecido: ${String(rules.mode)} (use ${RULE_MODES.join(', ')})`)
  if (!Array.isArray(rules.changes)) throw new WorkError(400, 'rules.changes deve ser uma lista')
}

/** Cache do rules-parity do worktree: por trabalho + versão dos worktrees, 60 s. */
const GATE_TTL_MS = 60_000

const now = () => new Date().toISOString()

export class WorksService {
  private gates = new Map<string, { at: number; value: Promise<RulesGate[]> }>()

  constructor(readonly d: WorksDeps) {}

  private async record(id: string): Promise<WorkRecord> {
    const w = await this.d.store.get(id)
    if (!w) throw new WorkError(404, `trabalho não encontrado: ${id}`)
    return w
  }

  // --- anexos ---------------------------------------------------------------------

  /** Ids do staging do pedido, conferidos (lista, ≤ 10, existentes). Recusa = 400 com a mensagem. */
  async staged(ids: unknown): Promise<StagedMeta[]> {
    try {
      return await checkStaged(this.d.operator.dataDir, ids)
    } catch (e) {
      if (e instanceof AttachmentError) throw new WorkError(400, e.message, { code: e.code })
      throw e
    }
  }

  /** Prende os anexos ao trabalho: move para `DATA_DIR/works/<id>/attachments/` e grava no registro. */
  async bindAttachments(id: string, staged: StagedMeta[]): Promise<WorkAttachment[]> {
    if (!staged.length) return []
    const w = await this.record(id)
    const bound = await attachToWork(this.d.operator.dataDir, id, staged, w.attachments?.length ?? 0)
    await this.d.store.update(id, (r) => ({ ...r, attachments: [...(r.attachments ?? []), ...bound] }))
    return bound
  }

  private check(generator: string) {
    return (this.d.rulesCheck ?? defaultRulesCheck(this.d.roots))(generator)
  }

  private auth() {
    return this.d.operator.token ? ` x-nxtag-token:${this.d.operator.token}` : ''
  }

  /** Contexto extra do operador pelo tipo do trabalho (regras com change-set, produto novo). */
  private briefOf(w: WorkRecord): string {
    if (w.kind === 'novo-produto' && w.newProduct && !w.draft) return newProductBrief(w, this.d.playbook ?? playbookPath(this.d.roots))
    if (w.rules && (!w.proposal || w.proposal.status === 'accepted')) return rulesBrief({ id: w.id, rules: w.rules })
    return ''
  }

  // --- pedir ajuste ---------------------------------------------------------------

  /** "Pedir ajuste": sem `workId` cria o trabalho (passo Pedido) e o texto vira a 1ª mensagem do operador. */
  async ask(input: AskInput): Promise<{ id: string; workId: string; created: boolean }> {
    const staged = await this.staged(input.attachments)
    const text = (typeof input.text === 'string' ? input.text : '').trim() || (typeof input.title === 'string' ? input.title.trim() : '') || (staged.length ? 'Veja os anexos.' : '')
    if (!text) throw new WorkError(400, 'escreva o pedido')
    if ((input.kind as string) === 'novo-produto') throw new WorkError(400, 'produto novo nasce em POST /api/products/drafts')
    const hint = [
      input.context ? `Contexto técnico:\n${input.context}` : '',
      input.repos?.length ? `Repos que provavelmente mudam: ${input.repos.join(', ')}` : '',
    ].filter(Boolean)
    if (input.workId) {
      await this.send(input.workId, [text, ...hint].join('\n\n'), staged)
      return { id: input.workId, workId: input.workId, created: false }
    }
    if (input.product && !PRODUCT_IDS.includes(input.product)) throw new WorkError(400, `produto desconhecido: ${input.product}`)
    if (input.kind && !KINDS.includes(input.kind)) throw new WorkError(400, `tipo desconhecido: ${input.kind}`)
    if (input.repos && (!Array.isArray(input.repos) || input.repos.some((r) => !REPO_KEYS.includes(r as RepoKey)))) throw new WorkError(400, `repos deve ser uma lista de ${REPO_KEYS.join(', ')}`)
    checkRules(input.kind, input.rules)
    // mudar regras com anexos: o operador propõe; o change-set só existe depois do aceite
    const proposing = input.kind === 'regras' && input.rules?.mode === 'mudar' && staged.length > 0
    const manual = proposing ? (input.rules!.changes as unknown[]).map(safeDescribe) : []
    const product = input.product ?? inferProduct(`${input.about ?? ''} ${text}`)
    const created = await this.d.store.create((id) => {
      const title = input.title?.trim() ? titleOf(input.title) : titleOf(text)
      const slug = slugOf(title)
      return {
        id,
        title,
        product,
        ask: text,
        ...(input.about ? { about: input.about } : {}),
        kind: input.kind ?? inferKind(`${input.about ?? ''} ${text}`),
        repos: [],
        branch: `nxtag/${id}-${slug}`,
        kbPlan: { vault: this.d.kbVault, slug: `nxtag-${id}-${slug}` },
        worktrees: [],
        sessions: [],
        runs: [],
        ...(input.rules ? { rules: proposing ? { ...rulesRecord(input.rules), changes: [] } : rulesRecord(input.rules) } : {}),
        ...(proposing ? { proposal: { status: 'waiting', items: [], questions: [], revisions: [] } satisfies Proposal } : {}),
        createdAt: now(),
        updatedAt: now(),
      }
    })
    const bound = await this.bindAttachments(created.id, staged)
    let work = bound.length ? await this.record(created.id) : created
    if (input.rules?.draftJson !== undefined && created.rules) {
      // rascunho do rules.json na pasta do trabalho (fora dos repos): o operador copia para o worktree
      const dir = join(workHome(this.d.operator.dataDir, created.id), 'rules-draft')
      const file = join(dir, `${created.rules.generator}.rules.json`)
      await mkdir(dir, { recursive: true })
      await writeFile(file, `${JSON.stringify(input.rules.draftJson, null, 2)}\n`, 'utf8')
      work = await this.d.store.update(created.id, (w) => ({ ...w, rules: { ...w.rules!, draft: file } }))
    }
    const brief = proposing ? proposalBrief({ id: work.id, rules: work.rules! }, this.d.operator.apiBase, this.auth(), manual) : this.briefOf(work)
    const first = [text, input.about ? `(sobre: ${input.about})` : '', ...hint, attachmentsBlock(bound), brief].filter(Boolean).join('\n\n')
    const s = startOperator(work, this.d.operator, first)
    await this.d.store.update(created.id, (w) => ({ ...w, sessions: [...w.sessions, s.id] }))
    return { id: created.id, workId: created.id, created: true }
  }

  /**
   * Mensagem para o operador do trabalho (revive a sessão gravada ou abre outra), com os
   * anexos novos presos ao trabalho e listados no texto. Sessão viva no worktree sem a
   * pasta de anexos nas `additionalDirectories`: reabre com o resumo da conversa.
   */
  async send(id: string, text: string, staged: StagedMeta[] = []): Promise<{ ok: true; sessionId: string }> {
    let w = await this.record(id)
    if (w.closedAt) throw new WorkError(409, 'trabalho encerrado')
    const hadAttachments = (w.attachments?.length ?? 0) > 0
    const bound = await this.bindAttachments(id, staged)
    if (bound.length) w = await this.record(id)
    const msg = [text, attachmentsBlock(bound)].filter(Boolean).join('\n\n')
    let s = liveOperator(w, this.d.operator)
    if (s && bound.length && !hadAttachments && s.cwd !== workHome(this.d.operator.dataDir, id)) {
      const recap = await this.recap(s.id)
      this.d.operator.sessions.close(s.id)
      s = startOperator(w, this.d.operator, `${recap ? `Resumo do que foi conversado:\n\n${recap}\n\n` : ''}${msg}`)
      const sid = s.id
      await this.d.store.update(id, (r) => ({ ...r, sessions: [...r.sessions, sid] }))
      return { ok: true, sessionId: sid }
    }
    if (!s) {
      s = startOperator(w, this.d.operator)
      const sid = s.id
      await this.d.store.update(id, (r) => ({ ...r, sessions: [...r.sessions, sid] }))
    }
    await s.send(msg)
    return { ok: true, sessionId: s.id }
  }

  /** As últimas falas da sessão (pessoa e operador), para reabrir a conversa em outro lugar. */
  private async recap(sessionId: string): Promise<string> {
    const prev = await this.d.readEvents(sessionId).catch(() => [] as UiEvent[])
    return messagesFromEvents(prev)
      .filter((m) => m.role === 'user' || m.role === 'operator')
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'Pessoa' : 'Você'}: ${m.text.slice(0, 600)}`)
      .join('\n\n')
  }

  // --- proposta de mudança de regras (anexos) --------------------------------------

  private async proposalWork(id: string): Promise<WorkRecord & { rules: WorkRules; proposal: Proposal }> {
    const w = await this.record(id)
    if (w.closedAt) throw new WorkError(409, 'trabalho encerrado')
    if (w.kind !== 'regras' || !w.rules || !w.proposal) throw new WorkError(409, 'proposta de regras só vale para trabalho de regras aberto com anexos')
    return w as WorkRecord & { rules: WorkRules; proposal: Proposal }
  }

  /** O operador manda a proposta: cada item com a origem e validado contra a main. Nada vai ao worktree. */
  async propose(id: string, input: ProposalInput): Promise<Proposal> {
    const w = await this.proposalWork(id)
    if (w.proposal.status === 'accepted') throw new WorkError(409, 'a proposta já foi aceita: o change-set está no trabalho')
    const r = checkProposal(w, await this.check(w.rules.generator), input)
    if (!r.proposal) throw new WorkError(400, `proposta recusada: ${r.rejected.map((x) => x.reason).join('; ')}`, { rejected: r.rejected })
    const next = await this.d.store.update(id, (x) => ({ ...x, proposal: { ...x.proposal!, ...r.proposal!, status: 'proposed', at: now() } }))
    return next.proposal!
  }

  /** Aceitar (`regras:editar`): a proposta vira o change-set do trabalho e o operador começa no worktree. */
  async acceptProposal(id: string, by?: string): Promise<WorkDetail> {
    const w = await this.proposalWork(id)
    if (w.proposal.status === 'accepted') throw new WorkError(409, 'a proposta já foi aceita')
    if (w.proposal.status !== 'proposed' || !w.proposal.items.length) throw new WorkError(409, w.proposal.status === 'revising' ? 'você pediu correções: espere a proposta corrigida' : 'o assistente ainda não mandou uma proposta com itens')
    // revalida contra a main de agora (pode ter mudado desde a proposta)
    const chk = await this.check(w.rules.generator)
    const r = checkProposal(w, chk, { items: w.proposal.items.map((i) => ({ change: i.change, from: i.from })), questions: w.proposal.questions })
    if (!r.proposal) throw new WorkError(409, `a main mudou e a proposta não vale mais: ${r.rejected.map((x) => x.reason).join('; ')}`, { rejected: r.rejected })
    const next = await this.d.store.update(id, (x) => ({
      ...x,
      rules: { ...x.rules!, changes: r.proposal!.items.map((i) => i.change), hasSource: chk.hasSource },
      proposal: { ...x.proposal!, items: r.proposal!.items, status: 'accepted', acceptedAt: now(), acceptedBy: by ?? this.d.operatorName },
    }))
    await this.send(id, `A pessoa aceitou a proposta (${next.rules!.changes.length} ${next.rules!.changes.length === 1 ? 'item' : 'itens'}). Agora sim, aplique no worktree:\n\n${rulesBrief({ id, rules: next.rules! })}`)
    return this.detail(id)
  }

  /** "Pedir correções": o texto vai ao operador; a proposta fica esperando a versão corrigida. */
  async reviseProposal(id: string, text: string): Promise<WorkDetail> {
    const w = await this.proposalWork(id)
    if (w.proposal.status === 'accepted') throw new WorkError(409, 'a proposta já foi aceita')
    const t = text.trim()
    if (!t) throw new WorkError(400, 'escreva o que corrigir')
    await this.d.store.update(id, (x) => ({ ...x, proposal: { ...x.proposal!, status: 'revising', revisions: [...x.proposal!.revisions, { text: t, at: now() }] } }))
    await this.send(id, `Pedidos de correção da proposta:\n\n${t}\n\nCorrija e mande a proposta inteira de novo com POST /api/works/${id}/proposal.`)
    return this.detail(id)
  }

  // --- plano para aprovar (todo trabalho) -----------------------------------------

  private async planWork(id: string): Promise<WorkRecord> {
    const w = await this.record(id)
    if (w.closedAt) throw new WorkError(409, 'trabalho encerrado')
    if (w.draft) throw new WorkError(409, 'rascunho de produto novo: as regras propostas são o plano dele (POST /api/products/drafts/:id/rules)')
    return w
  }

  /** O operador manda o plano (linguagem simples) e para: a escrita continua travada até o aceite. */
  async sendPlan(id: string, input: PlanInput): Promise<WorkPlan> {
    const w = await this.planWork(id)
    const cur = planOf(w)
    if (cur.origin === 'proposal') throw new WorkError(409, `trabalho de regras com anexos: o plano dele é a proposta (POST /api/works/${id}/proposal)`)
    if (cur.origin === 'new-product') throw new WorkError(409, 'produto novo: as regras aceitas já são o plano deste trabalho')
    if (cur.status === 'accepted') throw new WorkError(409, 'o plano já foi aprovado: siga com ele')
    let checked: ReturnType<typeof checkPlan>
    try {
      checked = checkPlan(input ?? {})
    } catch (e) {
      throw new WorkError(400, `plano recusado: ${e instanceof Error ? e.message : e}`)
    }
    const next = await this.d.store.update(id, (x) => {
      const { repoWhy: _r, ...prev } = planOf(x)
      return { ...x, plan: { ...prev, ...checked, origin: 'plan', status: 'proposed', proposedAt: now() } }
    })
    return planOf(next)
  }

  /**
   * "Aprovar o plano": grava quem e quando, libera preparar e escrever nos repos do plano
   * e o operador continua sozinho (recebe a aprovação na conversa). Regras com anexos:
   * é o aceite da proposta.
   */
  async approvePlan(id: string, by?: string): Promise<WorkDetail> {
    const w = await this.planWork(id)
    const cur = planOf(w)
    if (cur.origin === 'proposal') return this.acceptProposal(id, by)
    if (cur.status === 'accepted') throw new WorkError(409, 'o plano já foi aprovado')
    if (cur.status !== 'proposed') throw new WorkError(409, cur.status === 'revising' ? 'você pediu ajuste: espere o plano novo' : 'o assistente ainda não mandou o plano')
    const next = await this.d.store.update(id, (x) => ({ ...x, plan: { ...planOf(x), origin: 'plan', status: 'accepted', approvedBy: by ?? this.d.operatorName, approvedAt: now() } }))
    const repos = planOf(next).repos
    await this.send(
      id,
      `A pessoa aprovou o plano. Agora sim: prepare os worktrees só dos repos do plano (${repos.join(', ')}) com POST ${this.d.operator.apiBase}/api/works/${id}/prepare repos:='${JSON.stringify(repos)}' e siga o plano aprovado. Escreva só nesses worktrees; nada de push, deploy, seed ou merge.`,
    )
    return this.detail(id)
  }

  /** "Pedir ajuste": o texto vai ao operador; o plano espera a versão nova e a escrita segue travada. */
  async revisePlan(id: string, text: string): Promise<WorkDetail> {
    const w = await this.planWork(id)
    const cur = planOf(w)
    if (cur.origin === 'proposal') return this.reviseProposal(id, text)
    if (cur.status === 'accepted') throw new WorkError(409, 'o plano já foi aprovado')
    if (cur.status === 'none') throw new WorkError(409, 'o assistente ainda não mandou o plano')
    const t = (text ?? '').trim()
    if (!t) throw new WorkError(400, 'escreva o ajuste que você quer')
    await this.d.store.update(id, (x) => {
      const p = planOf(x)
      return { ...x, plan: { ...p, origin: 'plan', status: 'revising', revisions: [...p.revisions, { text: t, at: now() }] } }
    })
    await this.send(id, `A pessoa pediu ajuste no plano:\n\n${t}\n\nRefaça o plano e mande inteiro de novo com POST /api/works/${id}/plan. Continue sem escrever nada até a aprovação.`)
    return this.detail(id)
  }

  // --- preparar: worktrees só nos repos tocados ------------------------------------

  /**
   * Cria (ou reaproveita) o worktree na branch do trabalho em cada repo pedido, abre o
   * plano kb se ainda não existe e, se o operador ainda roda fora de worktree, reabre a
   * conversa dentro do worktree principal assim que o turno atual termina.
   */
  async prepare(id: string, repos: RepoKey[]): Promise<{ worktrees: WorkRecord['worktrees']; plan: string; log: string[] }> {
    const { next, log } = await this.ensureWorktrees(id, repos)
    this.moveIntoWorktree(next)
    return { worktrees: next.worktrees, plan: next.kbPlan.slug, log }
  }

  /** Cria os worktrees que faltam e o plano kb (sem mexer na conversa). */
  async ensureWorktrees(id: string, repos: RepoKey[]): Promise<{ next: WorkRecord; log: string[] }> {
    const w = await this.record(id)
    if (w.closedAt) throw new WorkError(409, 'trabalho encerrado')
    if (w.draft) throw new WorkError(409, 'rascunho de produto novo: aceite as regras propostas antes (nada de worktree antes disso)')
    if (w.proposal && w.proposal.status !== 'accepted') throw new WorkError(409, `${PLAN_FIRST}: aceite a proposta antes — nada vai ao worktree antes da revisão e do aceite`, { plan: 'proposal' })
    const approved = planOf(w)
    if (approved.status !== 'accepted') throw new WorkError(409, `${PLAN_FIRST}: nada é preparado nem alterado antes do plano aprovado`, { plan: approved.status })
    if (!Array.isArray(repos) || !repos.length || repos.some((r) => !REPO_KEYS.includes(r))) throw new WorkError(400, `repos deve ser uma lista de ${REPO_KEYS.join(', ')}`)
    const outside = repos.filter((r) => !approved.repos.includes(r))
    if (outside.length) throw new WorkError(409, `${outside.join(', ')} não ${outside.length === 1 ? 'está' : 'estão'} no plano aprovado (o plano toca só ${approved.repos.join(', ')})`, { outside })
    const log: string[] = []
    const added: WorkRecord['worktrees'] = []
    for (const repo of [...new Set(repos)]) {
      if (w.worktrees.some((x) => x.repo === repo)) continue
      const main = this.d.roots[repo]
      const existing = await worktreeOn(main, w.branch)
      if (existing) {
        added.push({ repo, path: existing })
        log.push(`${REPO_NAMES[repo]}: worktree já existia em ${existing}`)
        continue
      }
      const branchExists = await git(main, ['rev-parse', '--verify', '--quiet', `refs/heads/${w.branch}`]).then(
        () => true,
        () => false,
      )
      try {
        const r = await this.d.worktrees.create({ repoPath: main, branch: w.branch, base: 'main', existing: branchExists, install: this.d.install ?? true })
        added.push({ repo, path: r.path })
        log.push(`${REPO_NAMES[repo]}: worktree ${r.path}`)
      } catch (e) {
        throw new WorkError(500, `não consegui criar o worktree em ${REPO_NAMES[repo]}: ${e instanceof Error ? e.message : e}`, { log })
      }
    }
    const next = await this.d.store.update(id, (r) => {
      const worktrees = [...r.worktrees, ...added.filter((a) => !r.worktrees.some((x) => x.repo === a.repo))]
      return { ...r, worktrees, repos: worktrees.map((x) => x.repo) }
    })

    const plan = (await this.d.plans()).find((p) => p.vault === next.kbPlan.vault && p.slug === next.kbPlan.slug)
    if (!plan) {
      const r = await this.d.kbDev(['start', next.kbPlan.slug, '--vault', next.kbPlan.vault, '--project', REPO_NAMES[next.worktrees[0].repo], '--title', next.title])
      log.push(r.ok ? `plano kb ${next.kbPlan.slug} criado` : `kb dev start falhou: ${r.output.slice(0, 300)}`)
    }
    return { next, log }
  }

  /** Operador rodando fora de worktree: quando o turno acabar, abre a conversa no worktree principal. */
  moveIntoWorktree(w: WorkRecord) {
    const cur = liveOperator(w, this.d.operator)
    if (!w.worktrees.length || (cur && cur.cwd === w.worktrees[0].path)) return
    const rotate = async () => {
      const recap = cur ? await this.recap(cur.id) : ''
      if (cur) this.d.operator.sessions.close(cur.id)
      const fresh = (await this.d.store.get(w.id)) ?? w
      const b = this.briefOf(fresh)
      const brief = b ? `\n\n${b}` : ''
      const prompt = `Os worktrees deste trabalho estão prontos (${fresh.worktrees.map((x) => `${x.repo}: ${x.path}`).join(', ')}). Esta conversa continua agora dentro do worktree principal. Siga de onde parou.${recap ? `\n\nResumo do que foi conversado:\n\n${recap}` : ''}${brief}`
      const s = startOperator(fresh, this.d.operator, prompt)
      await this.d.store.update(w.id, (r) => ({ ...r, sessions: [...r.sessions, s.id] }))
    }
    if (!cur || !['running', 'queued', 'starting'].includes(cur.state)) {
      void rotate()
      return
    }
    const unsub = cur.subscribe(cur.lastSeq, (e) => {
      if (e.kind === 'status' && ['idle', 'closed', 'error'].includes(e.state)) {
        unsub()
        void rotate()
      }
    })
  }

  // --- leitura: passo, status, impacto, checklist ---------------------------------

  async list(filter?: { status?: string; about?: string }): Promise<WorkListItem[] | (WorkDetail & { need?: string })[]> {
    const plans = await this.d.plans()
    const all = (await this.d.store.list()).filter((w) => !w.draft && (!w.closedAt || w.publishedAt) && (!filter?.about || w.about === filter.about))
    const details = (await Promise.all(all.map((w) => this.build(w, plans)))).map((d) => {
      const need = needOf(d)
      return need ? { ...d, need } : d
    })
    const rows = filter?.status ? details.filter((w) => w.status === filter.status) : details
    if (filter?.status) return rows
    return rows.map(({ impact: _i, tests: _t, ship: _s, worktrees: _w, tasks: _ta, session: _se, ready: _r, runs: _ru, blockers: _b, rules: _rl, attachments: _a, proposal: _p, newProductRules: _n, workPlan: _wp, progress: _pg, lastChangeAt: _lc, lastHumanTestAt: _lh, testLink: _tl, ...w }) => w)
  }

  async detail(id: string): Promise<WorkDetail> {
    const w = await this.record(id)
    if (w.draft) throw new WorkError(404, `trabalho não encontrado: ${id} (é um rascunho de produto novo: GET /api/products/drafts/${id})`)
    return this.build(w, await this.d.plans())
  }

  private async build(w: WorkRecord, plans: PlanLike[]): Promise<WorkDetail> {
    const plan = plans.find((p) => p.vault === w.kbPlan.vault && p.slug === w.kbPlan.slug) ?? null
    const [infos, bySession, activity, lastHumanTestAt] = await Promise.all([
      Promise.all(w.worktrees.map((x) => worktreeInfo(x.repo, x.path))),
      Promise.all(w.sessions.map(async (s) => ({ s, events: await this.d.readEvents(s).catch(() => [] as UiEvent[]) }))),
      plan ? this.d.activity(plan.vault, plan.slug).catch(() => undefined) : Promise.resolve(undefined),
      this.d.humanTests ? this.d.humanTests(w.id).catch(() => undefined) : Promise.resolve(undefined),
    ])
    // última alteração: o mais recente entre os commits e os arquivos não commitados dos worktrees
    const changes = await Promise.all(infos.filter((i) => i.files.length).map((i) => lastChangeOf(i.path)))
    const lastChangeAt = changes.filter((x): x is string => !!x).sort().at(-1)
    const test = { ...(lastChangeAt ? { lastChangeAt } : {}), ...(lastHumanTestAt ? { lastHumanTestAt } : {}) }

    const events = bySession.flatMap((x) => x.events)
    const impact: Impact[] = filesImpact(infos.map((i) => ({ repo: i.repo, files: i.files })))
    let pairingBlockers: string[] = []
    if (infos.some((i) => i.repo === 'app' || i.repo === 'mastra')) {
      const overrides = Object.fromEntries(infos.filter((i) => i.repo !== 'agents').map((i) => [i.repo, i.path])) as Partial<Roots>
      const [mainApp, mainMastra] = await Promise.all([git(this.d.roots.app, ['rev-parse', 'HEAD']).catch(() => '?'), git(this.d.roots.mastra, ['rev-parse', 'HEAD']).catch(() => '?')])
      const version = infos.map((i) => `${i.repo}:${i.head}:${i.files.length}:${i.diff.insertions}:${i.diff.deletions}`).join('|')
      const p = await (this.d.pairing ?? defaultPairing)({
        product: w.product,
        main: this.d.roots,
        work: resolveRoots(overrides, this.d.roots),
        mainVersion: `${mainApp.trim()}|${mainMastra.trim()}`,
        workVersion: version,
      })
      impact.unshift(...p.impact)
      pairingBlockers = p.blockers
    }

    // trabalho de regras: checklist de cópias e rules-parity do worktree (critério extra de passo)
    let rules: WorkDetail['rules']
    if (w.kind === 'regras' && w.rules) {
      const changed = Object.fromEntries(infos.map((i) => [i.repo, i.files.map((f) => f.path)]))
      const overrides = Object.fromEntries(infos.map((i) => [i.repo, i.path])) as Partial<Roots>
      const version = infos.map((i) => `${i.repo}:${i.head}:${i.dirty}:${i.diff.insertions}:${i.diff.deletions}:${i.files.map((f) => f.path).join(',')}`).join('|') || 'main'
      const parity = await this.rulesGate(w, resolveRoots(overrides, this.d.roots), version)
      const { draft: _d, ...rest } = w.rules
      rules = { ...rest, checklist: checklistState(rulesCopies(w.rules), changed), parity }
    }

    const sid = w.sessions.at(-1)
    const live = sid ? this.d.operator.sessions.get(sid) : undefined
    const stored = sid && !live ? this.d.operator.sessions.stored(sid) : undefined
    const sessionState = live?.state ?? stored?.state
    const pending = live ? live.pendingPermissions().length : 0
    const lastText = lastOperatorText(events)
    const workPlan = planOf(w)

    const r = deriveStep({
      ship: w.ship,
      publishedAt: w.publishedAt,
      plan,
      worktrees: infos.map((i) => ({ repo: i.repo, dirty: i.dirty, ahead: i.ahead })),
      pairingBlockers,
      guardDenials: guardDenials(events),
      session: sessionState ? { state: sessionState, pendingPermissions: pending, lastOperatorText: lastText } : null,
      activity,
      planWaiting: workPlan.status === 'proposed',
      test,
      ...(rules ? { rulesGate: { ok: rules.parity.every((p) => p.ok), blockers: rules.parity.flatMap((p) => p.blockers) } } : {}),
    })

    const messages = bySession.flatMap((x) => messagesFromEvents(x.events, x.s))
    const progress = progressOf({
      plan: workPlan,
      worktrees: infos.length,
      changedFiles: infos.reduce((n, i) => n + i.files.length, 0),
      readyClosed: r.step >= 5,
      test: { ...test, tested: testedAfterChange(test) },
      ...(w.ship ? { ship: w.ship } : {}),
      ...(w.publishedAt ? { publishedAt: w.publishedAt } : {}),
      reads: readsOf(messages, this.d.roots),
    })

    return {
      id: w.id,
      title: w.title,
      product: w.product,
      step: r.step,
      ask: w.ask,
      ...(w.about ? { about: w.about } : {}),
      kind: w.kind,
      repos: w.repos,
      status: r.status,
      branch: w.branch,
      plan: { id: w.kbPlan.slug, vault: w.kbPlan.vault, tasksDone: r.tasksDone, tasksTotal: r.tasksTotal },
      updatedAt: new Date(Math.max(Date.parse(w.updatedAt), events.at(-1)?.ts ?? 0)).toISOString(),
      lastMessage: lastText ?? fallbackMessage(r.step, r.status),
      impact,
      ...(w.ship ? { ship: w.ship } : {}),
      worktrees: infos.map(({ files: _f, head: _h, ...x }) => x),
      tasks: r.tasks,
      session: {
        id: sid ?? '—',
        model: live?.model ?? stored?.model ?? w.operatorConfig?.model ?? 'claude',
        permissionMode: (live?.permissionMode ?? w.operatorConfig?.permissionMode ?? this.d.operator.permissionMode ?? 'auto') as OperatorPermissionMode,
        state: pending ? 'waiting' : sessionState && ['running', 'queued', 'starting'].includes(sessionState) ? 'streaming' : 'idle',
        messages,
      },
      ready: r.ready,
      runs: w.runs,
      blockers: r.blockers,
      ...(rules ? { rules } : {}),
      ...(w.attachments?.length ? { attachments: w.attachments.map(({ n, name, size, kind, warnings }) => ({ n, name, size, kind, warnings })) } : {}),
      ...(w.proposal ? { proposal: w.proposal } : {}),
      workPlan,
      progress,
      ...test,
      testLink: testLinkOf(w),
      ...(w.newProduct?.name && w.newProduct.slug ? { newProduct: { name: w.newProduct.name, slug: w.newProduct.slug, ...(w.newProduct.modality ? { modality: w.newProduct.modality } : {}), ...(w.newProduct.baseFamily ? { baseFamily: w.newProduct.baseFamily } : {}) } } : {}),
      ...(w.newProduct?.rules && !w.draft ? { newProductRules: { rules: w.newProduct.rules, gaps: w.newProduct.gaps } } : {}),
    }
  }

  /** rules-parity dos geradores tocados na raiz do trabalho, em cache pela versão dos worktrees. */
  private rulesGate(w: WorkRecord, roots: Roots, version: string): Promise<RulesGate[]> {
    const key = `${w.id}|${version}`
    const hit = this.gates.get(key)
    if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit.value
    for (const k of this.gates.keys()) if (k.startsWith(`${w.id}|`)) this.gates.delete(k)
    const value = (this.d.rulesGate ?? defaultRulesGate)(roots, [w.rules!.generator])
    value.catch(() => this.gates.delete(key))
    this.gates.set(key, { at: Date.now(), value })
    return value
  }

  // --- ações humanas --------------------------------------------------------------

  /**
   * "Validar" (5 → 6): grava quem/quando e o roteiro de merge, por repo, com os commits à
   * frente da main. Sem um teste seu depois da última alteração, recusa dizendo isso.
   */
  async validate(id: string): Promise<WorkDetail> {
    const d = await this.detail(id)
    const tested = d.ready.find((r) => r.id === TESTED_ID)
    if (!d.ship && !tested?.done)
      throw new WorkError(409, `ainda não dá para validar: ${NEED_TEST}`, { step: d.step, blockers: d.blockers, testLink: d.testLink, ...(tested?.evidence ? { evidence: tested.evidence } : {}) })
    if (d.step !== 5) {
      const why = d.blockers[0] ?? d.ready.find((r) => !r.done)?.label ?? `o trabalho está no passo ${d.step}`
      throw new WorkError(409, `ainda não dá para validar: ${why}`, { step: d.step, blockers: d.blockers })
    }
    const w = await this.record(id)
    const merges: Ship['merges'] = []
    for (const x of w.worktrees) {
      const commits = await commitsAhead(this.d.roots[x.repo], w.branch)
      if (commits > 0) merges.push({ repo: x.repo, branch: w.branch, commits })
    }
    if (!merges.length) throw new WorkError(409, 'nada para mergear: nenhum repo tem commits à frente da main')
    const ship: Ship = { approvedAt: now(), approvedBy: this.d.operatorName, merges, deploySteps: deploySteps(merges.map((m) => m.repo), w.branch) }
    await this.d.store.update(id, (r) => ({ ...r, ship }))
    return this.detail(id)
  }

  /** "Marcar como no ar" (6 → 7): só com a branch já contida na main de cada repo do roteiro. */
  async publish(id: string): Promise<WorkDetail> {
    const w = await this.record(id)
    if (!w.ship) throw new WorkError(409, 'o trabalho ainda não foi validado (pronto para produção)')
    if (w.publishedAt) return this.detail(id)
    const missing: string[] = []
    for (const m of w.ship.merges) if (!(await isMerged(this.d.roots[m.repo], m.branch))) missing.push(REPO_NAMES[m.repo])
    if (missing.length) throw new WorkError(409, `falta mergear ${w.branch} na main de ${missing.join(' e ')}`, { missing })
    await this.d.store.update(id, (r) => ({ ...r, publishedAt: now() }))
    return this.detail(id)
  }

  /** Registro gravado do trabalho (Publicar lê a branch, os repos e o `ship`). */
  async get(id: string): Promise<WorkRecord> {
    return this.record(id)
  }

  /**
   * Publicar pela receita (feature `deploy`) terminou: o trabalho vai para "No ar". Quem
   * chama já juntou a branch na main de cada repo da receita.
   */
  async markPublished(id: string): Promise<WorkDetail> {
    const w = await this.record(id)
    if (!w.ship) throw new WorkError(409, 'valide primeiro: o trabalho não está em "Pronto p/ produção"')
    if (!w.publishedAt) await this.d.store.update(id, (r) => ({ ...r, publishedAt: now() }))
    return this.detail(id)
  }

  /** Desfazer (rollback) depois de publicado: o trabalho volta para "Pronto p/ produção". */
  async unpublish(id: string): Promise<WorkDetail> {
    await this.record(id)
    await this.d.store.update(id, ({ publishedAt: _p, ...r }) => r)
    return this.detail(id)
  }

  /**
   * Encerrar: remove os worktrees do trabalho — só com `confirm` igual ao id (confirmação
   * explícita). Branch só sai se já estiver mergeada (`git branch -d`); a main não muda.
   */
  async close(id: string, opts: { confirm?: string; force?: boolean }): Promise<{ removed: string[]; kept: string[]; mainsUntouched: boolean }> {
    const w = await this.record(id)
    if (opts.confirm !== id) throw new WorkError(409, `confirme digitando o id do trabalho (${id}) para remover os worktrees`, { requiresConfirmation: id })
    const before = await Promise.all(REPO_KEYS.map((k) => mainStatus(this.d.roots[k])))
    for (const s of w.sessions) this.d.operator.sessions.close(s)
    const removed: string[] = []
    const kept: string[] = []
    for (const x of w.worktrees) {
      try {
        await this.d.worktrees.remove(this.d.roots[x.repo], x.path, { force: opts.force })
        removed.push(x.path)
      } catch (e) {
        kept.push(`${x.path} (${e instanceof Error ? e.message.split('\n')[0] : e})`)
      }
    }
    for (const repo of w.repos) await git(this.d.roots[repo], ['branch', '-d', w.branch]).catch(() => {})
    const after = await Promise.all(REPO_KEYS.map((k) => mainStatus(this.d.roots[k])))
    const left = w.worktrees.filter((x) => kept.some((k) => k.startsWith(x.path)))
    await this.d.store.update(id, (r) => ({ ...r, worktrees: left, ...(left.length ? {} : { closedAt: now() }) }))
    return { removed, kept, mainsUntouched: JSON.stringify(before) === JSON.stringify(after) }
  }

  /** Libera/nega um pedido de permissão pendente do operador. */
  resolvePermission(id: string, permissionId: string, behavior: 'allow' | 'deny'): boolean {
    const w = this.d.store.peek(id)
    const sid = w?.sessions.at(-1)
    const s = sid ? this.d.operator.sessions.get(sid) : undefined
    return s ? s.resolvePermission(permissionId, { behavior }) : false
  }

  /** Troca o modo de permissão e/ou o modelo da conversa (grava no trabalho e aplica na sessão viva). */
  async setOperatorConfig(id: string, cfg: OperatorConfig): Promise<OperatorConfig> {
    const w = await this.d.store.update(id, (r) => ({ ...r, operatorConfig: { ...r.operatorConfig, ...cfg } }))
    const sid = w.sessions.at(-1)
    const s = sid ? this.d.operator.sessions.get(sid) : undefined
    if (s && cfg.permissionMode && typeof s.setPermissionMode === 'function') await s.setPermissionMode(cfg.permissionMode).catch(() => {})
    if (s && cfg.model && typeof s.setModel === 'function') await s.setModel(cfg.model).catch(() => {})
    return w.operatorConfig ?? {}
  }

  async interrupt(id: string): Promise<boolean> {
    const w = await this.record(id)
    const sid = w.sessions.at(-1)
    const s = sid ? this.d.operator.sessions.get(sid) : undefined
    if (!s) return false
    await s.interrupt()
    return true
  }

  /** Sessão viva do operador (para o SSE). */
  liveSession(id: string): AgentSession | undefined {
    const w = this.d.store.peek(id)
    const sid = w?.sessions.at(-1)
    return sid ? this.d.operator.sessions.get(sid) : undefined
  }
}

/** Linha de uma mudança que a pessoa marcou na tela (ainda não validada). */
function safeDescribe(c: unknown): string {
  try {
    return describeChange(c as never)
  } catch {
    return JSON.stringify(c)
  }
}

/** O que fica gravado do pedido de regras (o rascunho vai para um arquivo, não para o works.json). */
function rulesRecord(r: NonNullable<AskInput['rules']>): WorkRules {
  return {
    generator: r.generator,
    changes: r.changes,
    mode: r.mode,
    hasSource: r.hasSource === true,
    ...(r.rule ? { rule: r.rule } : {}),
    ...(r.divergences ? { divergences: r.divergences } : {}),
  }
}

/** Roteiro de merge e deploy (executado pelo humano): skills → Mastra → app. */
export function deploySteps(repos: RepoKey[], branch: string): string[] {
  const steps: string[] = []
  if (repos.includes('agents')) steps.push(`Mergear ${branch} na main do nxt-training-agents (e copiar o .skill gerado para o nxtapp-vps/specs se a skill mudou)`)
  if (repos.includes('mastra'))
    steps.push(`Mergear ${branch} na main do nxtapp-vps e fazer o deploy do Mastra (make deploy-mastra${repos.includes('agents') ? '; make seed-skills-prod para a skill nova' : ''})`)
  if (repos.includes('app')) steps.push(`Mergear ${branch} na main do nxt-app-workout e publicar o app${repos.includes('mastra') ? ' — depois do Mastra, para a validação aceitar antes do app oferecer' : ''}`)
  steps.push('Voltar aqui e "marcar como no ar"')
  return steps
}
