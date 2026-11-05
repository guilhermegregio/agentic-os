import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DelegationTracker, guardHook, type CreateSessionInput, type SessionManager, type UiEvent } from '@agentic-os/agent-runtime'
import { createGuard, GUARD_PREFIX } from './guard.js'
import { messagesFromEvent, messagesFromEvents, OPERATOR_AGENTS, startOperator } from './session.js'
import type { WorkRecord } from '../works/types.js'

// Funcionalidade: Delegar tarefas mecânicas

type SDKMessageLike = Record<string, unknown>

const TASK = 'rodar pnpm verify nos 3 scripts avançados'

/** O que o `AgentSession` faz com cada mensagem do SDK: o evento `sdk` e, depois, as delegações. */
function replay(msgs: SDKMessageLike[], clock: { t: number }) {
  const tracker = new DelegationTracker(OPERATOR_AGENTS, () => clock.t)
  const events: UiEvent[] = []
  let seq = 0
  for (const msg of msgs) {
    events.push({ kind: 'sdk', msg, seq: ++seq, ts: clock.t } as UiEvent)
    for (const delegation of tracker.see(msg as never)) events.push({ kind: 'delegation', delegation, seq: ++seq, ts: clock.t })
    clock.t += 1000
  }
  return events
}

const callAgent = (id: string, input: Record<string, unknown>): SDKMessageLike => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: { content: [{ type: 'text', text: 'Vou mandar o Haiku rodar a verificação.' }, { type: 'tool_use', id, name: 'Agent', input }] },
})

const agentResult = (id: string, text: string, meta?: Record<string, unknown>, isError = false): SDKMessageLike => ({
  type: 'user',
  parent_tool_use_id: null,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: [{ type: 'text', text }] }] },
  ...(meta ? { tool_use_result: meta } : {}),
})

test('subagentes do operador: Haiku varre e verifica, Sonnet aplica o mesmo patch; nenhum cria outro subagente', () => {
  assert.equal(OPERATOR_AGENTS.varredor.model, 'haiku')
  assert.equal(OPERATOR_AGENTS.verificador.model, 'haiku')
  assert.equal(OPERATOR_AGENTS.aplicador.model, 'sonnet')
  for (const [name, a] of Object.entries(OPERATOR_AGENTS)) {
    assert.ok(a.tools?.length, name)
    assert.ok(!a.tools!.includes('Agent') && !a.tools!.includes('Task'), name)
    assert.match(a.prompt, /deploy/, name)
  }
  // só o aplicador escreve
  assert.ok(!OPERATOR_AGENTS.varredor.tools!.includes('Edit') && !OPERATOR_AGENTS.verificador.tools!.includes('Write'))
})

// Cenário: "O assistente principal não troca de modelo"
test('a sessão do operador leva os subagentes e o guard, e fica no modelo da conversa', () => {
  const created: CreateSessionInput[] = []
  const sessions = { create: (i: CreateSessionInput) => (created.push(i), {}) } as unknown as SessionManager
  const dataDir = mkdtempSync(join(tmpdir(), 'nxtag-deleg-'))
  const roots = { app: '/r/app', mastra: '/r/mastra', agents: '/r/agents' }
  const work = (model?: string) =>
    ({
      id: 'w-900',
      title: 'teste',
      product: 'iniciante',
      kind: 'ajuste',
      ask: 'x',
      branch: 'b',
      kbPlan: { slug: 's', vault: 'nxt' },
      worktrees: [],
      sessions: [],
      ...(model ? { operatorConfig: { model } } : {}),
    }) as unknown as WorkRecord
  const deps = { sessions, dataDir, roots, apiBase: 'http://x', worktreesOf: () => [], knowledge: '' }

  startOperator(work('opus'), deps)
  startOperator(work(), deps)
  assert.equal(created[0].model, 'opus')
  assert.equal('model' in created[1], false, 'sem escolha: o modelo padrão da conversa, nunca o dos subagentes')
  for (const c of created) {
    assert.equal(c.agents, OPERATOR_AGENTS)
    assert.equal(typeof c.guard, 'function')
  }
})

// Cenário: "A conversa mostra a delegação recolhida"
test('delegação vira um bloco "delegou para Haiku" com resultado e tempo do tool_result', () => {
  const clock = { t: Date.parse('2026-11-05T10:00:00Z') }
  const events = replay(
    [
      callAgent('tu-1', { description: TASK, prompt: 'rode pnpm verify em …', subagent_type: 'verificador' }),
      agentResult('tu-1', '42/42 verde nos 3 scripts.', { status: 'completed', content: [{ type: 'text', text: '42/42 verde nos 3 scripts.' }], totalDurationMs: 61_000, resolvedModel: 'claude-haiku-5-5' }),
    ],
    clock,
  )

  // ao vivo: o bloco nasce "rodando" e o fim chega com o mesmo id
  const live = events.flatMap((e) => messagesFromEvent(e, 's1')).filter((m) => m.role === 'delegation')
  assert.equal(live.length, 2)
  assert.equal(live[0].id, live[1].id)
  assert.deepEqual(live[0].delegation, { model: 'haiku', task: TASK, state: 'running' })

  const msgs = messagesFromEvents(events, 's1')
  assert.deepEqual(
    msgs.map((m) => m.role),
    ['operator', 'delegation'],
    'a chamada ao Agent não aparece como ação solta',
  )
  const d = msgs[1]
  assert.equal(d.text, `delegou para Haiku: ${TASK}`)
  assert.equal(d.tool, 'Agent')
  assert.equal(d.at, '2026-11-05T10:00:00.000Z', 'fica onde começou')
  assert.deepEqual(d.delegation, { model: 'haiku', task: TASK, state: 'done', result: '42/42 verde nos 3 scripts.', durationMs: 61_000, seconds: 61, ok: true })
})

test('delegação que falha fica "falhou" com o erro como resultado', () => {
  const events = replay([callAgent('tu-2', { description: 'aplicar o deload nos 6 geradores', subagent_type: 'aplicador' }), agentResult('tu-2', 'erro: arquivo não encontrado', undefined, true)], { t: 0 })
  const [, d] = messagesFromEvents(events)
  assert.equal(d.text, 'delegou para Sonnet: aplicar o deload nos 6 geradores')
  assert.equal(d.delegation?.state, 'failed')
  assert.equal(d.delegation?.ok, false)
  assert.equal(d.delegation?.result, 'erro: arquivo não encontrado')
  assert.equal(d.delegation?.durationMs, 1000)
})

test('subagente em segundo plano: o fim vem do task_notification', () => {
  const events = replay(
    [
      callAgent('tu-3', { description: 'listar os geradores com duração', subagent_type: 'varredor' }),
      agentResult('tu-3', 'Async agent launched', { status: 'async_launched', agentId: 'a1', description: 'x', prompt: 'x', outputFile: '/o' }),
      { type: 'system', subtype: 'task_notification', task_id: 't1', tool_use_id: 'tu-3', status: 'completed', output_file: '/o', summary: '6 geradores usam a duração.', usage: { total_tokens: 1, tool_uses: 3, duration_ms: 38_000 } },
    ],
    { t: 0 },
  )
  const ds = messagesFromEvents(events).filter((m) => m.role === 'delegation')
  assert.equal(ds.length, 1)
  assert.deepEqual(ds[0].delegation, { model: 'haiku', task: 'listar os geradores com duração', state: 'done', result: '6 geradores usam a duração.', durationMs: 38_000, seconds: 38, ok: true })
})

test('modelo do subagente: override do Agent > definição > o da conversa', () => {
  const ds = (input: Record<string, unknown>) => new DelegationTracker(OPERATOR_AGENTS).see(callAgent('x', input) as never)[0]
  assert.equal(ds({ description: 'a', subagent_type: 'verificador', model: 'sonnet' }).model, 'sonnet')
  assert.equal(ds({ description: 'a', subagent_type: 'aplicador' }).model, 'sonnet')
  assert.equal(ds({ description: 'a', subagent_type: 'general-purpose' }).model, 'inherit')
  assert.equal(messagesFromEvent({ kind: 'delegation', delegation: ds({ description: 'a' }), seq: 1, ts: 0 })[0].text, 'delegou para o modelo da conversa: a')
})

test('dentro do subagente: o texto dele não vira fala do assistente; as ações seguem como ações', () => {
  const inner: UiEvent = {
    kind: 'sdk',
    seq: 1,
    ts: 0,
    msg: { type: 'assistant', parent_tool_use_id: 'tu-1', message: { content: [{ type: 'text', text: 'rodando…' }, { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'pnpm verify' } }] } },
  } as UiEvent
  assert.deepEqual(
    messagesFromEvent(inner).map((m) => [m.role, m.text]),
    [['tool', 'pnpm verify']],
  )
})

// Cenário: "A delegação obedece as mesmas travas"
test('guard no subagente: sem plano aprovado nega escrita, e deploy é sempre negado', async () => {
  const wt = mkdtempSync(join(tmpdir(), 'nxtag-wt-'))
  let accepted = false
  const guard = createGuard({ cwd: wt, writableRoots: () => [wt], protectedRoots: () => [], plan: () => ({ accepted, repos: ['mastra'], worktrees: [{ repo: 'mastra', path: wt }] }) })
  const denied: Array<{ tool: string; from?: { agentId?: string; agentType?: string } }> = []
  const hook = guardHook((tool, input, from) => {
    const r = guard(tool, input)
    if (r) denied.push({ tool, from })
    return r
  })
  const pre = (tool_name: string, tool_input: Record<string, unknown>) =>
    hook(
      { hook_event_name: 'PreToolUse', session_id: 's', transcript_path: '', cwd: wt, tool_name, tool_input, tool_use_id: 'x', agent_id: 'sub-1', agent_type: 'aplicador' } as never,
      'x',
      { signal: new AbortController().signal },
    ) as Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>

  const write = await pre('Write', { file_path: join(wt, 'a.ts'), content: 'x' })
  assert.equal(write.hookSpecificOutput?.permissionDecision, 'deny')
  assert.ok(write.hookSpecificOutput?.permissionDecisionReason?.startsWith(GUARD_PREFIX))
  assert.match(write.hookSpecificOutput!.permissionDecisionReason!, /plano aprovado/)
  assert.deepEqual(denied[0], { tool: 'Write', from: { agentId: 'sub-1', agentType: 'aplicador' } })

  accepted = true
  assert.deepEqual(await pre('Write', { file_path: join(wt, 'a.ts'), content: 'x' }), {}, 'com o plano aprovado, o worktree do plano libera')
  for (const command of ['git push origin main', `cd ${wt} && make deploy-mastra`, 'pnpm exec mastra deploy', 'supabase db push'])
    assert.equal((await pre('Bash', { command })).hookSpecificOutput?.permissionDecision, 'deny', command)
  assert.deepEqual(await pre('Read', { file_path: join(wt, 'a.ts') }), {})
})

test('o bloqueio do subagente aparece na conversa dizendo quem tentou', () => {
  const [m] = messagesFromEvent({ kind: 'guard_denied', toolName: 'Write', input: {}, message: `${GUARD_PREFIX}: falta o plano aprovado`, agentId: 'sub-1', agentType: 'aplicador', seq: 1, ts: 0 })
  assert.equal(m.role, 'guard')
  assert.equal(m.tool, 'Write · subagente aplicador')
  assert.match(m.text, /falta o plano aprovado/)
})
