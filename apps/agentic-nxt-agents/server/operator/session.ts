import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DELEGATION_TOOLS, type AgentDefinition, type AgentSession, type Delegation, type SessionExtras, type SessionManager, type UiEvent } from '@agentic-os/agent-runtime'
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

// --- subagentes: tarefas mecânicas num modelo mais barato -----------------------------

const SUBAGENT_RULES = `
Regras (as mesmas do assistente principal — o guard vale para você também):
- Nunca push, deploy, seed, merge nem publicação. Comando negado pelo guard: não contorne,
  devolva o que foi negado no resultado.
- Escreva só nos worktrees do trabalho, e só se o plano já foi aprovado (antes disso o guard
  nega toda escrita). As mains ("no ar") são só leitura.
- Faça só a tarefa pedida, sem decidir nada de produto. Termine com um resultado curto, em
  linguagem simples: o que fez, o que passou, o que falhou (com o arquivo e a linha).`

/**
 * Subagentes do operador (opção `agents` do SDK). O assistente principal fica no modelo da
 * conversa e entrega a eles o que é mecânico: Haiku varre e roda verificação; Sonnet aplica o
 * mesmo patch em vários geradores. Nenhum deles cria outro subagente.
 */
export const OPERATOR_AGENTS: Record<string, AgentDefinition> = {
  varredor: {
    description: 'Tarefa mecânica de LEITURA: varrer/listar arquivos, achar onde algo aparece, contar ocorrências, resumir um trecho. Não altera nada.',
    model: 'haiku',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    prompt: `Você varre código e devolve o que achou (arquivo:linha + uma frase). Só lê: não edite nem crie arquivo, e no Bash só comandos de leitura.
${SUBAGENT_RULES}`,
  },
  verificador: {
    description: 'Tarefa mecânica de VERIFICAÇÃO: rodar `pnpm verify`/`smoke`/testes/evals de um ou mais pacotes e relatar o que passou e o que falhou. Não corrige nada.',
    model: 'haiku',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    prompt: `Você roda verificações (verify, smoke, testes, evals) e relata o resultado: quantos passaram, o que falhou e onde. Não corrija nada e não edite arquivo.
${SUBAGENT_RULES}`,
  },
  aplicador: {
    description: 'Tarefa mecânica REPETITIVA de escrita: aplicar o MESMO patch (já decidido pelo assistente principal) em vários geradores/cópias, nos worktrees do trabalho, depois do plano aprovado.',
    model: 'sonnet',
    tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'],
    prompt: `Você aplica exatamente o patch descrito em cada arquivo indicado, sem mudar mais nada, e relata arquivo por arquivo o que mudou (ou por que não deu).
${SUBAGENT_RULES}`,
  },
}

function extrasFor(w: WorkRecord, deps: OperatorDeps, cwd: string, additionalDirectories: string[]): SessionExtras {
  return {
    additionalDirectories,
    systemPromptAppend: systemPromptFor(w, deps),
    guard: createGuard({ cwd, writableRoots: () => deps.worktreesOf(w.id), plan: () => deps.planGate?.(w.id) ?? planGateOf(w) }),
    agents: OPERATOR_AGENTS,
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

const MODEL_NAME: Record<string, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable', inherit: 'o modelo da conversa' }

/** Delegação → mensagem da conversa (o id é o do `tool_use`: a de fim substitui a de início). */
function delegationMessage(d: Delegation, sessionId: string): SessionMessage {
  const done = d.state !== 'running'
  return {
    id: `${sessionId}:agent-${d.toolUseId}`,
    role: 'delegation',
    tool: 'Agent',
    text: `delegou para ${MODEL_NAME[d.model] ?? d.model}: ${d.task}`,
    at: new Date(d.startedAt).toISOString(),
    delegation: {
      model: d.model,
      task: d.task,
      state: d.state,
      ...(d.result ? { result: d.result } : {}),
      ...(done && d.durationMs != null ? { durationMs: d.durationMs, seconds: Math.max(1, Math.round(d.durationMs / 1000)) } : {}),
      ...(done ? { ok: d.state === 'done' } : {}),
    },
  }
}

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
    case 'delegation':
      return [delegationMessage(e.delegation, sessionId)]
    case 'guard_denied':
      return [{ id: id(0), role: 'guard', tool: e.agentType ? `${e.toolName} · subagente ${e.agentType}` : e.toolName, text: e.message.startsWith(GUARD_PREFIX) ? e.message : `${GUARD_PREFIX}: ${e.message}`, at }]
    case 'permission_request':
      return [{ id: id(0), role: 'tool', tool: e.toolName, text: `pede permissão: ${toolText(e.toolName, e.input)}`, at, permission: { id: e.id, pending: true } }]
    case 'error':
      return [{ id: id(0), role: 'operator', text: `⚠ ${e.error}`, at }]
    case 'sdk': {
      const msg = e.msg as { type: string; parent_tool_use_id?: string | null; message?: { content?: Block[] | string } }
      if (msg.type !== 'assistant' || !Array.isArray(msg.message?.content)) return []
      // dentro de um subagente: o texto dele vai no resultado da delegação; as ações ficam como ações
      const sub = Boolean(msg.parent_tool_use_id)
      const out: SessionMessage[] = []
      msg.message.content.forEach((b, k) => {
        if (b.type === 'text' && b.text?.trim() && !sub) out.push({ id: id(k), role: 'operator', text: b.text, at })
        // a chamada ao `Agent` vira o bloco de delegação (evento `delegation`)
        else if (b.type === 'tool_use' && b.name && !DELEGATION_TOOLS.has(b.name)) out.push({ id: id(k), role: 'tool', tool: b.name, text: toolText(b.name, b.input), at })
      })
      return out
    }
    default:
      return []
  }
}

/**
 * Conversa inteira a partir dos eventos gravados (permissões resolvidas saem de "pendente";
 * a delegação fica no lugar em que começou, com o estado do fim).
 */
export function messagesFromEvents(events: UiEvent[], sessionId = ''): SessionMessage[] {
  const resolved = new Set(events.filter((e) => e.kind === 'permission_resolved').map((e) => (e as { id: string }).id))
  const out: SessionMessage[] = []
  const at = new Map<string, number>()
  for (const m of events.flatMap((e) => messagesFromEvent(e, sessionId))) {
    const i = m.delegation ? at.get(m.id) : undefined
    if (i != null) {
      out[i] = m
      continue
    }
    if (m.delegation) at.set(m.id, out.length)
    out.push(m.permission && resolved.has(m.permission.id) ? { ...m, permission: { ...m.permission, pending: false } } : m)
  }
  return out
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
