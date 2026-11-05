import { useEffect, useRef, useState } from 'react'
import { DenyNote, useCan } from '~/components/access'
import { Badge, Btn, Dot } from '~/components/ui'
import { cx } from '~/lib/format'
import { isMock, sseUrl } from '~/lib/http'
import { interruptOperator, resolvePermission, sendToOperator, setOperatorConfig } from './api'
import { streamReply } from './mock'
import type { Delegation, OperatorModel, PermissionMode, SessionMessage, WorkDetail } from './types'

const roleCls: Record<SessionMessage['role'], string> = {
  user: 'ml-8 bg-primary/15 border-primary/30',
  operator: 'mr-8 bg-secondary border-border',
  tool: 'mr-8 border-dashed border-border bg-transparent font-mono text-[13px] text-muted-foreground',
  guard: 'mr-8 border-bad/40 bg-bad/10 text-bad',
  delegation: 'mr-8 border-border bg-background/40 text-[13px]',
}

type LiveState = WorkDetail['session']['state']

/** Estado da conversa em linguagem simples. */
const stateLabel: Record<LiveState, string> = { streaming: 'trabalhando', waiting: 'esperando você', idle: 'parado' }

/**
 * Conversa com o operador. No real: histórico do detalhe + SSE
 * (`/api/works/:id/session/events`) com mensagens, texto parcial e permissões.
 * No mock: resposta "streaming" simulada.
 */
export function SessionPanel({ work, fill }: { work: WorkDetail; fill?: boolean }) {
  const operate = useCan()('trabalhos:operar')
  const [msgs, setMsgs] = useState(work.session.messages)
  const [streaming, setStreaming] = useState<string | null>(null)
  const [state, setState] = useState<LiveState>(work.session.state)
  const [draft, setDraft] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setMsgs(work.session.messages), [work.session.messages])

  // stream de texto em pedaços (mock do SSE do operador)
  const stream = (full: string) => {
    let i = 0
    setStreaming('')
    const t = setInterval(() => {
      i += 3 + Math.floor(Math.random() * 6)
      if (i >= full.length) {
        clearInterval(t)
        setStreaming(null)
        setMsgs((m) => [...m, { id: crypto.randomUUID(), role: 'operator', at: new Date().toISOString(), text: full }])
      } else setStreaming(full.slice(0, i))
    }, 40)
    return () => clearInterval(t)
  }

  useEffect(() => {
    // trabalho investigando no mock: a conversa mostra só o que já está nela
    if (!isMock() || work.session.state !== 'streaming' || work.progress.phase === 'investigando') return
    return stream('Parcial: semana 1–3 passaram 18/18; semana 4 falhou 1 expectation (“sem empurrar vertical com ombro ativo”: achou Arnold Press no warmup). Ajustando o filtro do warmup…')
  }, [work.session.state])

  // SSE real: a sessão muda (rotação para o worktree) → reconecta pelo id do trabalho.
  useEffect(() => {
    if (isMock()) return
    // fora do loopback o token vai em `?token=` (o EventSource não manda header); essa URL
    // nunca é a da barra de endereço
    const es = new EventSource(sseUrl(`/api/works/${work.id}/session/events`))
    es.addEventListener('message', (e) => {
      const m = JSON.parse((e as MessageEvent).data) as SessionMessage
      if (m.role === 'operator') setStreaming(null)
      // delegação chega de novo com o mesmo id quando termina: substitui o "rodando"
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? (m.delegation ? cur.map((x) => (x.id === m.id ? m : x)) : cur) : [...cur, m]))
    })
    es.addEventListener('delta', (e) => {
      const { text } = JSON.parse((e as MessageEvent).data) as { text: string }
      setStreaming((s) => (s ?? '') + text)
    })
    es.addEventListener('state', (e) => {
      const { state: st } = JSON.parse((e as MessageEvent).data) as { state: LiveState }
      setState(st)
      if (st !== 'streaming') setStreaming(null)
    })
    es.addEventListener('permission', (e) => {
      const { id } = JSON.parse((e as MessageEvent).data) as { id: string }
      setMsgs((cur) => cur.map((m) => (m.permission?.id === id ? { ...m, permission: { id, pending: false } } : m)))
    })
    return () => es.close()
  }, [work.id, work.session.id])

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [msgs, streaming])

  const send = async () => {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    if (isMock()) setMsgs((m) => [...m, { id: crypto.randomUUID(), role: 'user', at: new Date().toISOString(), text }])
    await sendToOperator(work.id, text)
    if (isMock()) stream(streamReply(text))
  }

  const decide = async (permissionId: string, behavior: 'allow' | 'deny') => {
    await resolvePermission(work.id, permissionId, behavior)
    setMsgs((cur) => cur.map((m) => (m.permission?.id === permissionId ? { ...m, permission: { id: permissionId, pending: false } } : m)))
  }

  const live = streaming !== null
  const shown: LiveState = live ? 'streaming' : state
  return (
    <section className={cx('flex flex-col bg-card', fill ? 'min-h-0 flex-1' : 'h-[calc(100vh-7.5rem)] rounded-lg border border-border')}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Conversa com o assistente</h2>
          <SessionConfig work={work} operate={operate} />
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
          <Dot tone={shown === 'streaming' ? 'info' : shown === 'waiting' ? 'warn' : 'muted'} pulse={shown === 'streaming'} />
          {stateLabel[shown]}
        </span>
      </header>
      <div ref={box} className="flex-1 space-y-2 overflow-y-auto p-4">
        {groupMessages(msgs).map((g) =>
          g.kind === 'tools' ? (
            <ToolRun key={g.items[0].id} items={g.items} />
          ) : g.m.delegation ? (
            <DelegationRun key={g.m.id} d={g.m.delegation} at={g.m.at} />
          ) : (
            <MessageCard key={g.m.id} m={g.m} operate={operate} decide={decide} />
          ),
        )}
        {!live && work.workPlan.status === 'proposed' && (
          <div className="mr-8 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-[15px]">
            <div className="font-semibold text-warn">⏸ parado, esperando você</div>
            <div className="text-[13px] text-foreground/80">O plano está no topo da tela. O assistente não altera nada antes de você aprovar ou pedir ajuste.</div>
          </div>
        )}
        {live && (
          <div className={cx('rounded-lg border px-3 py-2 text-[15px]', roleCls.operator)}>
            <div className="mb-0.5 text-xs uppercase tracking-wider text-muted-foreground">assistente</div>
            {streaming}
            <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-primary align-middle" />
          </div>
        )}
      </div>
      {!operate ? (
        <footer className="border-t border-border p-3 text-center">
          <DenyNote cap="trabalhos:operar" />
          <div className="mt-0.5 text-[12px] text-muted-foreground">Você acompanha a conversa, mas não escreve nela.</div>
        </footer>
      ) : (
      <footer className="border-t border-border p-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          rows={2}
          placeholder="Mensagem para o operador (Enter envia, Shift+Enter quebra linha)"
          className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-[15px] outline-none focus:border-ring"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[13px] text-muted-foreground max-md:hidden">guard ativo: deny-list de deploy + escrita só em worktree</span>
          <div className="ml-auto flex gap-2">
            <Btn size="sm" variant="ghost" onClick={() => void interruptOperator(work.id)}>
              interromper
            </Btn>
            <Btn size="sm" variant="primary" onClick={() => void send()} disabled={!draft.trim()}>
              enviar
            </Btn>
          </div>
        </div>
      </footer>
      )}
    </section>
  )
}

const roleLabel: Record<SessionMessage['role'], string> = { user: 'você', operator: 'assistente', tool: 'ação', guard: 'bloqueado', delegation: 'delegou' }
const hhmm = (at: string) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

type Group = { kind: 'msg'; m: SessionMessage } | { kind: 'tools'; items: SessionMessage[] }

/** Ações seguidas (sem permissão pendente) viram um bloco só, fechado. */
export function groupMessages(msgs: SessionMessage[]): Group[] {
  const out: Group[] = []
  for (const m of msgs) {
    const quiet = m.role === 'tool' && !m.permission?.pending && !m.delegation
    const last = out.at(-1)
    if (quiet && last?.kind === 'tools') last.items.push(m)
    else if (quiet) out.push({ kind: 'tools', items: [m] })
    else out.push({ kind: 'msg', m })
  }
  return out
}

/** Caminho longo vira só o final (`…/pasta/arquivo`). */
const shortText = (t: string) => t.replace(/(?:\/[^\s/]+){3,}(\/[^\s/]+\/[^\s/]+)/g, '…$1')

function ToolRun({ items }: { items: SessionMessage[] }) {
  const [open, setOpen] = useState(false)
  const tools = [...new Set(items.map((m) => m.tool).filter(Boolean))].join(', ')
  return (
    <div className="mr-8 text-[13px] text-muted-foreground">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-secondary">
        <span className="w-3">{open ? '▾' : '▸'}</span>
        <span>
          {items.length} {items.length === 1 ? 'ação' : 'ações'} · {tools}
        </span>
        <span className="ml-auto">{hhmm(items.at(-1)!.at)}</span>
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 border-l border-border pl-3 font-mono text-[12px]">
          {items.map((m) => (
            <li key={m.id} className="truncate" title={m.text}>
              <span className="text-foreground/70">{m.tool}</span> {shortText(m.text)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const MODEL_NAME: Record<string, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable', inherit: 'o modelo da conversa' }
const modelName = (m: string) => MODEL_NAME[m.toLowerCase()] ?? MODEL_NAME[modelAlias(m)] ?? m

/** Tempo da delegação terminada: `seconds` do servidor, ou `durationMs` arredondado. */
const took = (d: Delegation) => {
  const s = d.seconds ?? (d.durationMs != null ? Math.max(1, Math.round(d.durationMs / 1000)) : undefined)
  return s == null ? undefined : s < 90 ? `${s}s` : `${Math.round(s / 60)} min`
}

/** Tarefa mecânica entregue a um subagente mais barato: fechada, com o resultado dentro. */
function DelegationRun({ d, at }: { d: Delegation; at: string }) {
  const [open, setOpen] = useState(false)
  const running = d.state === 'running'
  return (
    <div className="mr-8 rounded-lg border border-border bg-background/40 text-[13px]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left hover:bg-secondary">
        <span className="mt-px w-3 shrink-0 text-muted-foreground">{open ? '▾' : '▸'}</span>
        <span className="min-w-0 flex-1">
          <span className="text-muted-foreground">delegou para </span>
          <b className="text-foreground">{modelName(d.model)}</b>
          <span className="text-muted-foreground">: </span>
          <span className="text-foreground/90">{d.task}</span>
        </span>
        <span className={cx('shrink-0', running ? 'text-info' : d.state === 'failed' ? 'text-bad' : 'text-ok')}>
          {running ? (
            <span className="inline-flex items-center gap-1">
              <Dot tone="info" pulse /> rodando
            </span>
          ) : d.state === 'failed' ? (
            `✕ falhou${took(d) ? ` · ${took(d)}` : ''}`
          ) : (
            `✓ terminou${took(d) ? ` · ${took(d)}` : ''}`
          )}
        </span>
        <span className="shrink-0 text-muted-foreground max-md:hidden">{hhmm(at)}</span>
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2 pl-7 text-[13px]">
          {d.result ? <span className="text-foreground/90">{d.result}</span> : <span className="text-muted-foreground">ainda sem resultado</span>}
          <div className="mt-1 text-[12px] text-muted-foreground">tarefa mecânica num modelo mais barato · o assistente principal segue no modelo da conversa</div>
        </div>
      )}
    </div>
  )
}

function MessageCard({ m, operate, decide }: { m: SessionMessage; operate: boolean; decide: (id: string, b: 'allow' | 'deny') => Promise<void> }) {
  const ask = m.permission?.pending
  return (
    <div className={cx('rounded-lg border px-3 py-2 text-[15px]', ask ? 'mr-8 border-warn/50 bg-warn/10' : roleCls[m.role])}>
      <div className="mb-0.5 flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
        {ask ? 'pede permissão' : roleLabel[m.role]}
        {m.tool && <Badge>{m.tool}</Badge>}
        <span className="ml-auto normal-case">{hhmm(m.at)}</span>
      </div>
      <div className={cx('whitespace-pre-wrap', (ask || m.role === 'tool') && 'line-clamp-3 font-mono text-[13px]')} title={ask ? m.text : undefined}>
        {ask ? shortText(m.text.replace(/^pede permissão:\s*/, '')) : m.text}
      </div>
      {ask && operate && (
        <div className="mt-2 flex gap-2 font-sans">
          <Btn size="sm" variant="primary" onClick={() => void decide(m.permission!.id, 'allow')}>
            liberar
          </Btn>
          <Btn size="sm" onClick={() => void decide(m.permission!.id, 'deny')}>
            negar
          </Btn>
        </div>
      )}
    </div>
  )
}

const MODES: { v: PermissionMode; label: string; hint: string }[] = [
  { v: 'default', label: 'manual', hint: 'pede liberação para cada ação' },
  { v: 'acceptEdits', label: 'edições', hint: 'edita arquivos sem pedir; comandos pedem' },
  { v: 'auto', label: 'auto', hint: 'um classificador decide sem pedir' },
]
const MODELS: { v: OperatorModel; label: string }[] = [
  { v: 'opus', label: 'Opus' },
  { v: 'sonnet', label: 'Sonnet' },
  { v: 'haiku', label: 'Haiku' },
]
const modelAlias = (m: string): OperatorModel | '' => MODELS.find((x) => m.toLowerCase().includes(x.v))?.v ?? ''

/** Modo de permissão e modelo da conversa (vale na hora e nas próximas sessões do trabalho). */
function SessionConfig({ work, operate }: { work: WorkDetail; operate: boolean }) {
  const [mode, setMode] = useState<PermissionMode>(work.session.permissionMode ?? 'auto')
  const [model, setModel] = useState<OperatorModel | ''>(modelAlias(work.session.model))
  useEffect(() => setMode(work.session.permissionMode ?? 'auto'), [work.session.permissionMode])
  useEffect(() => setModel(modelAlias(work.session.model)), [work.session.model])
  const sel = 'rounded border border-input bg-background px-1.5 py-0.5 text-[13px] text-foreground disabled:opacity-60'
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground" title={`${work.session.id} · cwd ${work.worktrees[0]?.path ?? '—'}`}>
      <label className="inline-flex items-center gap-1">
        permissão
        <select
          aria-label="modo de permissão"
          className={sel}
          disabled={!operate}
          value={mode}
          title={MODES.find((x) => x.v === mode)?.hint}
          onChange={(e) => {
            const v = e.target.value as PermissionMode
            setMode(v)
            void setOperatorConfig(work.id, { permissionMode: v })
          }}
        >
          {MODES.map((x) => (
            <option key={x.v} value={x.v} title={x.hint}>
              {x.label}
            </option>
          ))}
          {mode === 'bypassPermissions' && <option value="bypassPermissions">sem checagem</option>}
        </select>
      </label>
      <label className="inline-flex items-center gap-1">
        modelo
        <select
          aria-label="modelo"
          className={sel}
          disabled={!operate}
          value={model}
          onChange={(e) => {
            const v = e.target.value as OperatorModel
            setModel(v)
            void setOperatorConfig(work.id, { model: v })
          }}
        >
          {!model && <option value="">padrão ({work.session.model})</option>}
          {MODELS.map((x) => (
            <option key={x.v} value={x.v}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
