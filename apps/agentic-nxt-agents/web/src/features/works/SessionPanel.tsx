import { useEffect, useRef, useState } from 'react'
import { DenyNote, useCan } from '~/components/access'
import { Badge, Btn, Dot } from '~/components/ui'
import { cx } from '~/lib/format'
import { isMock, sseUrl } from '~/lib/http'
import { interruptOperator, resolvePermission, sendToOperator } from './api'
import { streamReply } from './mock'
import type { SessionMessage, WorkDetail } from './types'

const roleCls: Record<SessionMessage['role'], string> = {
  user: 'ml-8 bg-primary/15 border-primary/30',
  operator: 'mr-8 bg-secondary border-border',
  tool: 'mr-8 border-dashed border-border bg-transparent font-mono text-[13px] text-muted-foreground',
  guard: 'mr-8 border-bad/40 bg-bad/10 text-bad',
}

type LiveState = WorkDetail['session']['state']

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
    if (!isMock() || work.session.state !== 'streaming') return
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
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]))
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
          <div className="mt-0.5 truncate font-mono text-[13px] text-muted-foreground">
            {work.session.id} · {work.session.model} · cwd {work.worktrees[0]?.path ?? '—'}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
          <Dot tone={shown === 'streaming' ? 'info' : shown === 'waiting' ? 'warn' : 'muted'} pulse={shown === 'streaming'} />
          {shown}
        </span>
      </header>
      <div ref={box} className="flex-1 space-y-2 overflow-y-auto p-4">
        {msgs.map((m) => (
          <div key={m.id} className={cx('rounded-lg border px-3 py-2 text-[15px]', roleCls[m.role])}>
            <div className="mb-0.5 flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
              {m.role}
              {m.tool && <Badge>{m.tool}</Badge>}
              <span className="ml-auto normal-case">{new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className="whitespace-pre-wrap">{m.text}</div>
            {m.permission?.pending && operate && (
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
        ))}
        {live && (
          <div className={cx('rounded-lg border px-3 py-2 text-[15px]', roleCls.operator)}>
            <div className="mb-0.5 text-xs uppercase tracking-wider text-muted-foreground">operator</div>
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
