import type { AgentDefinition, HookCallback, SDKMessage } from '@anthropic-ai/claude-agent-sdk'

export type { AgentDefinition }

/**
 * Delegação a subagente: o assistente principal chama o tool `Agent` (antigo `Task`) e o
 * subagente roda no modelo dele (ex.: Haiku), sem trocar o modelo da conversa. O
 * `DelegationTracker` acompanha cada chamada pelo `tool_use_id`: abre no `tool_use`, fecha
 * no `tool_result` correspondente (subagente em primeiro plano) ou no `task_notification`
 * (subagente que foi para o fundo).
 */

export const DELEGATION_TOOLS = new Set(['Agent', 'Task'])

export type Delegation = {
  /** `tool_use_id` da chamada ao tool `Agent`. */
  toolUseId: string
  /** Tipo do subagente (`subagent_type`), quando informado. */
  agent?: string
  /** Alias do modelo do subagente (`haiku`, `sonnet`, `opus`…) ou `inherit` (o da conversa). */
  model: string
  /** A tarefa em uma frase (`description`, ou o começo do `prompt`). */
  task: string
  state: 'running' | 'done' | 'failed'
  startedAt: number
  result?: string
  durationMs?: number
  ok?: boolean
}

/** `claude-haiku-5-5` → `haiku`; alias já curto passa direto; vazio → `inherit`. */
export function modelAlias(model: string | undefined): string {
  if (!model) return 'inherit'
  const m = model.toLowerCase()
  for (const a of ['haiku', 'sonnet', 'opus', 'fable']) if (m.includes(a)) return a
  return model
}

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean }

const blocksOf = (msg: SDKMessage): Block[] => {
  const c = (msg as { message?: { content?: unknown } }).message?.content
  return Array.isArray(c) ? (c as Block[]) : []
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => (b && typeof b === 'object' && (b as Block).type === 'text' ? String((b as { text?: unknown }).text ?? '') : ''))
    .filter(Boolean)
    .join('\n')
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

export class DelegationTracker {
  private open = new Map<string, Delegation>()

  constructor(
    private agents: Record<string, AgentDefinition> = {},
    private now: () => number = Date.now,
  ) {}

  /** Delegações que esta mensagem do SDK abre (`running`) ou fecha (`done`/`failed`). */
  see(msg: SDKMessage): Delegation[] {
    const parent = (msg as { parent_tool_use_id?: string | null }).parent_tool_use_id
    if (msg.type === 'assistant' && !parent) return this.opened(msg)
    if (msg.type === 'user') return this.closedByResult(msg)
    if (msg.type === 'system' && msg.subtype === 'task_notification') return this.closedByNotification(msg)
    return []
  }

  private opened(msg: SDKMessage): Delegation[] {
    const out: Delegation[] = []
    for (const b of blocksOf(msg)) {
      if (b.type !== 'tool_use' || !b.id || !DELEGATION_TOOLS.has(b.name ?? '')) continue
      const input = b.input ?? {}
      const s = (k: string) => (typeof input[k] === 'string' && (input[k] as string).trim() ? (input[k] as string).trim() : undefined)
      const agent = s('subagent_type')
      const d: Delegation = {
        toolUseId: b.id,
        ...(agent ? { agent } : {}),
        model: modelAlias(s('model') ?? (agent ? this.agents[agent]?.model : undefined)),
        task: clip(s('description') ?? s('prompt') ?? 'tarefa delegada', 200),
        state: 'running',
        startedAt: this.now(),
      }
      this.open.set(b.id, d)
      out.push(d)
    }
    return out
  }

  private closedByResult(msg: SDKMessage): Delegation[] {
    const results = blocksOf(msg).filter((b) => b.type === 'tool_result' && b.tool_use_id && this.open.has(b.tool_use_id))
    const out: Delegation[] = []
    for (const b of results) {
      const d = this.open.get(b.tool_use_id!)!
      // `tool_use_result` é do tool da mensagem: só dá para atribuir quando ela tem um resultado só
      const meta = results.length === 1 ? ((msg as { tool_use_result?: unknown }).tool_use_result as Record<string, unknown> | undefined) : undefined
      if (meta?.status === 'async_launched' || meta?.status === 'remote_launched') {
        // foi para o fundo: o fim chega num `task_notification`
        if (typeof meta.resolvedModel === 'string' && d.model === 'inherit') d.model = modelAlias(meta.resolvedModel)
        continue
      }
      this.open.delete(d.toolUseId)
      const ok = !b.is_error
      const text = (meta && Array.isArray(meta.content) ? textOf(meta.content) : '') || textOf(b.content)
      const model = d.model === 'inherit' && typeof meta?.resolvedModel === 'string' ? modelAlias(meta.resolvedModel) : d.model
      const durationMs = typeof meta?.totalDurationMs === 'number' ? meta.totalDurationMs : this.now() - d.startedAt
      out.push({ ...d, model, state: ok ? 'done' : 'failed', ok, durationMs, ...(text ? { result: clip(text, 4000) } : {}) })
    }
    return out
  }

  private closedByNotification(msg: SDKMessage): Delegation[] {
    const n = msg as { tool_use_id?: string; status?: string; summary?: string; usage?: { duration_ms?: number } }
    const d = n.tool_use_id ? this.open.get(n.tool_use_id) : undefined
    if (!d) return []
    this.open.delete(d.toolUseId)
    const ok = n.status === 'completed'
    return [{ ...d, state: ok ? 'done' : 'failed', ok, durationMs: n.usage?.duration_ms ?? this.now() - d.startedAt, ...(n.summary ? { result: clip(n.summary, 4000) } : {}) }]
  }
}

/**
 * Hook `PreToolUse` do guard. O CLI dispara os hooks da sessão também nas ferramentas dos
 * subagentes (o input traz `agent_id`/`agent_type`), então a mesma trava vale para o
 * assistente principal e para quem ele delega.
 */
export function guardHook(deny: (toolName: string, input: Record<string, unknown>, from?: { agentId?: string; agentType?: string }) => string | null): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== 'PreToolUse') return {}
    const input = (hookInput.tool_input ?? {}) as Record<string, unknown>
    const from = hookInput.agent_id ? { agentId: hookInput.agent_id, ...(hookInput.agent_type ? { agentType: hookInput.agent_type } : {}) } : undefined
    const reason = deny(hookInput.tool_name, input, from)
    return reason ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } } : {}
  }
}
