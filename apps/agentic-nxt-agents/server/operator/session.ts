import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentSession, SessionExtras, SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import { REPO_NAMES, type Roots } from '@agentic-os/nxt-domain'
import type { SessionMessage, WorkRecord } from '../works/types.js'
import type { OperatorPermissionMode } from '../boot/config.js'
import { PLAN_FIRST, planGateOf, planHowTo, planOf, type PlanGate } from '../works/plan.js'
import { createGuard, GUARD_PREFIX } from './guard.js'

/**
 * O operador: um `AgentSession` por trabalho, com `cwd` no worktree principal,
 * `additionalDirectories` com os outros worktrees (e as mains, só leitura — o guard
 * nega escrita fora dos worktrees), `systemPrompt.append` de `knowledge/operator.md`
 * + o contexto do trabalho, e o guard de deploy.
 */

export const KNOWLEDGE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../knowledge/operator.md')

export interface OperatorDeps {
  sessions: SessionManager
  dataDir: string
  /** Main dos repos NXT ("no ar"). */
  roots: Roots
  /** Base da API deste server, para o operador preparar os worktrees via HTTP. */
  apiBase: string
  token?: string
  /** Worktrees atuais do trabalho (o guard consulta a cada chamada de ferramenta). */
  worktreesOf: (workId: string) => string[]
  /**
   * Plano atual do trabalho (aceito? repos?) — o guard consulta a cada chamada: sem plano
   * aceito nega toda escrita; com plano, só nos worktrees dos repos dele.
   */
  planGate?: (workId: string) => PlanGate | undefined
  /**
   * Modo de permissão das sessões do operador (default `auto`: um classificador decide
   * cada ferramenta, sem parar para perguntar). O guard de deploy roda antes, como hook.
   */
  permissionMode?: OperatorPermissionMode
  /** Override do texto do `knowledge/operator.md` (testes). */
  knowledge?: string
}

/** Pasta do trabalho fora dos repos: `cwd` do operador enquanto não há worktree. */
export const workHome = (dataDir: string, id: string) => join(dataDir, 'works', id)

/** Onde o operador roda: worktree principal (o primeiro) ou a pasta do trabalho. */
export function operatorPlace(w: WorkRecord, deps: Pick<OperatorDeps, 'dataDir' | 'roots'>): { cwd: string; additionalDirectories: string[] } {
  const cwd = w.worktrees[0]?.path ?? workHome(deps.dataDir, w.id)
  return { cwd, additionalDirectories: otherDirs(w, deps, cwd) }
}

/** Anexos do trabalho (fora dos repos): o operador lê daqui. */
export const attachmentsHome = (dataDir: string, id: string) => join(workHome(dataDir, id), 'attachments')

const inside = (dir: string, root: string) => dir === root || dir.startsWith(`${root}/`)

/**
 * Os demais worktrees + as mains (só leitura), menos o `cwd`. Com anexos, a pasta deles
 * entra também (só leitura: o guard só libera escrita nos worktrees) — inclusive depois
 * que o `cwd` vai para o worktree.
 */
const otherDirs = (w: WorkRecord, deps: Pick<OperatorDeps, 'roots' | 'dataDir'>, cwd: string) => {
  const att = attachmentsHome(deps.dataDir, w.id)
  const extra = w.attachments?.length && !inside(att, cwd) ? [att] : []
  return [...w.worktrees.map((x) => x.path), ...Object.values(deps.roots), ...extra].filter((d) => d !== cwd)
}

export function workContext(w: WorkRecord, deps: Pick<OperatorDeps, 'apiBase' | 'token' | 'roots'>): string {
  const auth = deps.token ? ` x-nxtag-token:${deps.token}` : ''
  const wts = w.worktrees.length ? w.worktrees.map((x) => `  - ${x.repo} (${REPO_NAMES[x.repo]}): ${x.path}`).join('\n') : '  - (nenhum ainda)'
  const att = w.attachments?.length ? `\n- anexos (só leitura, fora dos repos): ${dirname(w.attachments[0].file)}` : ''
  if (w.draft)
    return `
## Este rascunho de produto novo

- id: ${w.id} — ainda **não é trabalho**: sem worktree, sem plano kb. Não edite repo nenhum.${att}
- mains (só leitura): ${Object.entries(deps.roots).map(([k, p]) => `${k}=${p}`).join(', ')}
- chame o app com o token:${auth || ' (sem token)'}
`
  const plan = planOf(w)
  const prep =
    plan.status !== 'accepted' && !w.proposal
      ? `
### Primeiro investigar, depois o plano — e PARAR
Nada é escrito antes do plano aprovado: o guard nega Edit/Write e todo Bash que escreve
(em qualquer repo, worktree ou pasta) e o app recusa preparar worktree ("${PLAN_FIRST}").
${plan.status === 'proposed' ? '\nO plano já foi mandado: **espere** a pessoa aprovar ou pedir ajuste. Não escreva nada.\n' : plan.status === 'revising' ? '\nA pessoa pediu ajuste: refaça o plano e mande inteiro de novo.\n' : ''}
1. Investigue **só lendo** o que está no ar (as mains abaixo).
2. Mande o plano pela API (abaixo) e **pare**.
3. Só depois do aceite (o app te avisa na conversa): prepare os worktrees dos repos do
   plano com \`POST ${deps.apiBase}/api/works/${w.id}/prepare\` e altere só neles.

${planHowTo(w.id, deps.apiBase, auth)}
`
      : w.proposal && w.proposal.status !== 'accepted'
        ? `
### Antes do aceite, nada de worktree
Este trabalho espera a sua **proposta** e o aceite da pessoa. O app recusa preparar
worktree antes disso. Mande a proposta com \`POST ${deps.apiBase}/api/works/${w.id}/proposal\`.
`
        : `
### Plano aprovado: preparar os worktrees (só nos repos do plano)
O plano aprovado toca: ${plan.repos.map((r) => `\`${r}\``).join(', ') || '(nenhum)'}. Peça ao app os worktrees desses repos
(o guard nega escrita em repo fora do plano):

\`\`\`
http --ignore-stdin POST ${deps.apiBase}/api/works/${w.id}/prepare repos:='${JSON.stringify(plan.repos)}'${auth}
\`\`\`

O app cria os worktrees com a branch acima (layout do \`wtree\`), abre o plano kb se
ainda não existir e reabre esta conversa dentro do worktree principal. Não crie
worktree na mão nem edite as mains. Repo que o trabalho não toca fica sem worktree.
`
  return `
## Este trabalho

- id: ${w.id} — produto: ${w.product} — tipo: ${w.kind}
- pedido original: ${w.ask}${w.about ? `\n- contexto: ${w.about}` : ''}
- branch (a mesma em todos os repos que ele toca): \`${w.branch}\`
- plano kb: \`${w.kbPlan.slug}\` no vault \`${w.kbPlan.vault}\`
- mains (só leitura): ${Object.entries(deps.roots).map(([k, p]) => `${k}=${p}`).join(', ')}
- worktrees:
${wts}${att}
${prep}`
}

export function systemPromptFor(w: WorkRecord, deps: Pick<OperatorDeps, 'apiBase' | 'token' | 'roots' | 'knowledge'>): string {
  const knowledge = deps.knowledge ?? readFileSync(KNOWLEDGE_FILE, 'utf8')
  return `${knowledge}\n${workContext(w, deps)}`
}

function extrasFor(w: WorkRecord, deps: OperatorDeps, cwd: string, additionalDirectories: string[]): SessionExtras {
  return {
    additionalDirectories,
    systemPromptAppend: systemPromptFor(w, deps),
    guard: createGuard({ cwd, writableRoots: () => deps.worktreesOf(w.id), plan: () => deps.planGate?.(w.id) ?? planGateOf(w) }),
  }
}

/** Abre uma sessão nova do operador para o trabalho, já com a primeira mensagem. */
export function startOperator(w: WorkRecord, deps: OperatorDeps, prompt?: string): AgentSession {
  const { cwd, additionalDirectories } = operatorPlace(w, deps)
  mkdirSync(cwd, { recursive: true })
  return deps.sessions.create({
    cwd,
    title: `${w.id} · ${w.title}`.slice(0, 90),
    permissionMode: w.operatorConfig?.permissionMode ?? deps.permissionMode ?? 'auto',
    ...(w.operatorConfig?.model ? { model: w.operatorConfig.model } : {}),
    prompt,
    ...extrasFor(w, deps, cwd, additionalDirectories),
  })
}

/** Sessão atual do operador com processo (viva ou revivida com o guard de novo), se houver. */
export function liveOperator(w: WorkRecord, deps: OperatorDeps): AgentSession | undefined {
  const id = w.sessions.at(-1)
  if (!id) return undefined
  let s = deps.sessions.get(id)
  if (!s) {
    const stored = deps.sessions.stored(id)
    if (!stored) return undefined
    s = deps.sessions.revive(id, extrasFor(w, deps, stored.cwd, otherDirs(w, deps, stored.cwd)))
  }
  // conversa antiga (gravada em `acceptEdits`) passa a valer no modo configurado
  const mode = w.operatorConfig?.permissionMode ?? deps.permissionMode ?? 'auto'
  if (s && s.permissionMode !== mode && typeof s.setPermissionMode === 'function') s.setPermissionMode(mode).catch(() => {})
  return s
}

// --- eventos da sessão → mensagens da conversa ------------------------------------

type Block = { type: string; text?: string; name?: string; input?: Record<string, unknown> }

function toolText(name: string, input: Record<string, unknown> = {}): string {
  const s = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : undefined)
  const text = s('command') ?? s('file_path') ?? s('notebook_path') ?? s('pattern') ?? s('url') ?? s('description') ?? JSON.stringify(input)
  return text.length > 240 ? `${text.slice(0, 240)}…` : text
}

/** Uma mensagem da conversa por evento durável (texto, ferramenta, guard, permissão, erro). */
export function messagesFromEvent(e: UiEvent, sessionId = ''): SessionMessage[] {
  const at = new Date(e.ts).toISOString()
  const id = (k: string | number) => `${sessionId}:${e.seq}-${k}`
  switch (e.kind) {
    case 'user_text':
      return [{ id: id(0), role: 'user', text: e.text, at }]
    case 'guard_denied':
      return [{ id: id(0), role: 'guard', tool: e.toolName, text: e.message.startsWith(GUARD_PREFIX) ? e.message : `${GUARD_PREFIX}: ${e.message}`, at }]
    case 'permission_request':
      return [{ id: id(0), role: 'tool', tool: e.toolName, text: `pede permissão: ${toolText(e.toolName, e.input)}`, at, permission: { id: e.id, pending: true } }]
    case 'error':
      return [{ id: id(0), role: 'operator', text: `⚠ ${e.error}`, at }]
    case 'sdk': {
      const msg = e.msg as { type: string; message?: { content?: Block[] | string } }
      if (msg.type !== 'assistant' || !Array.isArray(msg.message?.content)) return []
      const out: SessionMessage[] = []
      msg.message.content.forEach((b, k) => {
        if (b.type === 'text' && b.text?.trim()) out.push({ id: id(k), role: 'operator', text: b.text, at })
        else if (b.type === 'tool_use' && b.name) out.push({ id: id(k), role: 'tool', tool: b.name, text: toolText(b.name, b.input), at })
      })
      return out
    }
    default:
      return []
  }
}

/** Conversa inteira a partir dos eventos gravados (permissões resolvidas saem de "pendente"). */
export function messagesFromEvents(events: UiEvent[], sessionId = ''): SessionMessage[] {
  const resolved = new Set(events.filter((e) => e.kind === 'permission_resolved').map((e) => (e as { id: string }).id))
  return events.flatMap((e) => messagesFromEvent(e, sessionId)).map((m) => (m.permission && resolved.has(m.permission.id) ? { ...m, permission: { ...m.permission, pending: false } } : m))
}

/** Texto parcial ao vivo (`stream_event` com `text_delta`), ou `null`. */
export function deltaOf(e: UiEvent): string | null {
  if (e.kind !== 'sdk' || e.msg.type !== 'stream_event') return null
  const ev = (e.msg as { event?: { type?: string; delta?: { type?: string; text?: string } } }).event
  return ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta' ? (ev.delta.text ?? null) : null
}

/** Quantas vezes o guard negou algo nesta conversa. */
export const guardDenials = (events: UiEvent[]) => events.filter((e) => e.kind === 'guard_denied').length

/** Último texto do operador (a frase da lista de trabalhos). */
export function lastOperatorText(events: UiEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const m = messagesFromEvent(events[i]).filter((x) => x.role === 'operator' || x.role === 'guard')
    if (m.length) return m.at(-1)!.text
  }
  return undefined
}
