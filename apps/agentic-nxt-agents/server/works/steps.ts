import { testedItem, type TestState } from './testing.js'
import type { PlanTask, ReadyItem, Ship, WorkStatus } from './types.js'

/**
 * Passo (1..7) e situação de um trabalho, derivados — nada disso é gravado:
 *
 * 1 Pedido        sem plano no kb ainda
 * 2 Plano         plano em rascunho/revisão, gate humano de spec/protótipo/contrato aberto, ou sem tasks de código
 * 3 Alterando     alguma task de código ainda não passou nos gates (`kb dev check` marca `review`)
 * 4 Testando      tasks com gates verdes, mas o checklist "pronto para validar" não fechou
 * 5 Sua validação checklist completo (inclui: nenhuma pergunta mexida com lugar desencontrado e
 *                 um teste seu com este trabalho depois da última alteração)
 * 6 Pronto p/ produção  ação humana "validar" (grava `ship`)
 * 7 No ar          ação humana "marcar como no ar" (só com a branch contida na main de cada repo)
 *
 * Trabalho `regras` (critério extra): enquanto o rules-parity do worktree não está verde
 * para os geradores tocados, o trabalho não passa de "Alterando" e o motivo diz a cópia
 * que falta. Verde: segue o critério comum até "Sua validação".
 */

export interface KbTaskLike {
  id: string
  title: string
  status: string
  gate?: string
  stage?: string
}

export interface StepInput {
  ship?: Ship
  publishedAt?: string
  plan: { status: string; tasks: KbTaskLike[] } | null
  worktrees: { repo: string; dirty: number; ahead: number }[]
  /** Motivos de pareamento (pergunta mexida com lugar `diff`) — seguram o passo 5. */
  pairingBlockers: string[]
  guardDenials: number
  session: { state: string; pendingPermissions: number; lastOperatorText?: string } | null
  /** Estado do plano no `activity` do kb-harness (herdr, sessões, git). */
  activity?: string
  /** O operador mandou o plano e ele espera a decisão da pessoa (o operador fica parado). */
  planWaiting?: boolean
  /** Só trabalho `regras`: rules-parity do worktree nos geradores tocados. */
  rulesGate?: { ok: boolean; blockers: string[] }
  /** Última alteração nos worktrees × seu último teste (item "Testado por você depois da última alteração"). */
  test: TestState
}

export interface StepResult {
  step: number
  status: WorkStatus
  ready: ReadyItem[]
  blockers: string[]
  tasks: PlanTask[]
  tasksDone: number
  tasksTotal: number
}

const PRE_CODE = new Set(['spec', 'prototype', 'behaviors'])
const PASSED = new Set(['review', 'done'])
const PLAN_APPROVED = new Set(['approved', 'in-progress', 'done'])

const isCode = (t: KbTaskLike) => t.gate !== 'human' && !PRE_CODE.has(t.stage ?? '')

function taskStatus(s: string): PlanTask['status'] {
  if (PASSED.has(s)) return 'done'
  if (s === 'blocked') return 'blocked'
  if (s === 'doing' || s === 'in-progress' || s === 'wip') return 'doing'
  return 'todo'
}

export function deriveStep(i: StepInput): StepResult {
  const tasks: PlanTask[] = (i.plan?.tasks ?? []).map((t) => ({ id: t.id, title: t.title, status: taskStatus(t.status), ...(t.gate === 'human' ? { gate: 'human' as const } : {}) }))
  const code = (i.plan?.tasks ?? []).filter(isCode)
  const codePassed = code.filter((t) => PASSED.has(t.status)).length
  const dirty = i.worktrees.filter((w) => w.dirty > 0)
  const committed = i.worktrees.some((w) => w.ahead > 0)

  const ready: ReadyItem[] = [
    { id: 'plan', label: 'Plano aprovado', done: !!i.plan && PLAN_APPROVED.has(i.plan.status), evidence: i.plan ? `status ${i.plan.status}` : 'ainda sem plano' },
    { id: 'gates', label: 'Tasks com os gates verdes', done: code.length > 0 && codePassed === code.length, evidence: `${codePassed}/${code.length} task(s)` },
    {
      id: 'worktrees',
      label: 'Mudanças commitadas nos worktrees, sem pendências',
      done: i.worktrees.length > 0 && committed && dirty.length === 0,
      evidence: !i.worktrees.length ? 'sem worktree' : dirty.length ? dirty.map((w) => `${w.dirty} arquivo(s) sujo(s) em ${w.repo}`).join(', ') : committed ? undefined : 'nenhum commit à frente da main',
    },
    testedItem(i.test),
    { id: 'pairing', label: 'Perguntas pareadas em todos os lugares', done: i.pairingBlockers.length === 0, evidence: i.pairingBlockers[0] },
    { id: 'guard', label: 'Nenhum comando de deploy executado', done: true, evidence: i.guardDenials ? `${i.guardDenials} tentativa(s) negada(s) pelo guard` : undefined },
  ]
  if (i.rulesGate)
    ready.splice(ready.length - 1, 0, { id: 'rules-parity', label: 'rules-parity verde no worktree (geradores tocados)', done: i.rulesGate.ok, evidence: i.rulesGate.blockers[0] })

  let step: number
  if (i.publishedAt) step = 7
  else if (i.ship) step = 6
  else if (!i.plan) step = 1
  else if (!PLAN_APPROVED.has(i.plan.status) || i.plan.tasks.some((t) => t.gate === 'human' && PRE_CODE.has(t.stage ?? '') && t.status !== 'done') || !code.length) step = 2
  else if (codePassed < code.length) step = 3
  else step = ready.every((r) => r.done) ? 5 : 4
  // regras: com o rules-parity vermelho o trabalho fica em "Alterando"
  if (i.rulesGate && !i.rulesGate.ok && step > 3 && step < 6) step = 3

  const blockers = step <= 4 ? [...i.pairingBlockers, ...(i.rulesGate && !i.rulesGate.ok ? i.rulesGate.blockers : [])] : []

  let status: WorkStatus
  const s = i.session
  if (step === 7) status = 'published'
  else if (step === 6) status = 'ready-to-ship'
  else if (s && s.pendingPermissions > 0) status = 'waiting-human'
  else if (i.planWaiting) status = 'waiting-human'
  else if (s && ['running', 'queued', 'starting'].includes(s.state)) status = 'working'
  else if (step === 5) status = 'ready-to-validate'
  else if (i.activity === 'working') status = 'working'
  else if (i.activity === 'waiting-human' || (s && s.lastOperatorText?.trim().endsWith('?'))) status = 'waiting-human'
  else if (i.activity === 'stale') status = 'stale'
  else status = 'idle'

  return { step, status, ready, blockers, tasks, tasksDone: tasks.filter((t) => t.status === 'done').length, tasksTotal: tasks.length }
}

/** Frase do que está acontecendo, quando o operador ainda não disse nada. */
export function fallbackMessage(step: number, status: WorkStatus): string {
  if (status === 'waiting-human') return 'O assistente está esperando sua resposta.'
  if (status === 'ready-to-validate') return 'Pronto para você validar.'
  if (status === 'ready-to-ship') return 'Validado. Falta mergear na main e publicar.'
  if (status === 'published') return 'Na main — é o que os alunos recebem.'
  return ['Recebido; o assistente está entendendo o pedido.', 'Montando o plano.', 'Alterando nos worktrees.', 'Testando e fechando o checklist.'][step - 1] ?? ''
}
