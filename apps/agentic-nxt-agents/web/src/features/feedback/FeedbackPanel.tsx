import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { DenyNote, GuardBtn, useCan } from '~/components/access'
import { Card, Stars, Tabs } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import type { PlanExercise } from '~/lib/types'
import { feedbackExportUrl, getFeedback, rerunSameSeed, saveFeedback, sendFeedbackToAgent } from './api'
import type { Rating, RunFeedback } from './types'

type Scope = 'run' | 'day' | 'exercise'

const blank: Rating = { score: 0, comment: '' }

export function FeedbackPanel({ runId, workId, sessionDay, dayLabel, exercises }: {
  runId: string
  workId?: string
  sessionDay: number
  dayLabel: string
  exercises: PlanExercise[]
}) {
  const navigate = useNavigate()
  const [fb, setFb] = useState<RunFeedback | null>(null)
  const [scope, setScope] = useState<Scope>('run')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<'save' | 'send' | 'rerun' | null>(null)
  const canFeedback = useCan()('feedback')
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    getFeedback(runId)
      .then(setFb)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)))
  }, [runId])
  if (loadError && !fb)
    return (
      <Card title="Feedback">
        <div className="text-[13px] text-muted-foreground">indisponível: {loadError}</div>
      </Card>
    )
  if (!fb) return <Card title="Feedback">…</Card>

  const act = async (kind: 'save' | 'send' | 'rerun', fn: () => Promise<void>) => {
    setBusy(kind)
    setMsg(null)
    try {
      await fn()
    } catch (e) {
      setMsg({ tone: 'bad', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }
  const persist = async () => {
    const saved = await saveFeedback(fb)
    setFb(saved)
    setDirty(false)
    return saved
  }

  const update = (fn: (f: RunFeedback) => RunFeedback) => {
    setFb(fn(fb))
    setDirty(true)
  }
  const setDay = (r: Rating) => update((f) => ({ ...f, days: { ...f.days, [sessionDay]: r } }))
  const setEx = (id: string, r: Rating) => update((f) => ({ ...f, exercises: { ...f.exercises, [id]: r } }))
  const has = (r: Rating) => r.score > 0 || !!r.comment.trim()
  const count = Object.values(fb.days).filter(has).length + Object.values(fb.exercises).filter(has).length + (has(fb.run) ? 1 : 0)

  return (
    <Card
      title={`Feedback · ${count} item(ns)`}
      actions={
        <Tabs<Scope>
          value={scope}
          onChange={setScope}
          items={[
            { value: 'run', label: 'run' },
            { value: 'day', label: 'dia' },
            { value: 'exercise', label: 'exercício' },
          ]}
        />
      }
    >
      {scope === 'run' && <RatingBox value={fb.run} onChange={(r) => update((f) => ({ ...f, run: r }))} placeholder="Impressão geral do run…" />}
      {scope === 'day' && (
        <>
          <div className="mb-2 text-[13px] text-muted-foreground">{dayLabel}</div>
          <RatingBox value={fb.days[sessionDay] ?? blank} onChange={setDay} placeholder="O que ajustar neste dia…" />
        </>
      )}
      {scope === 'exercise' && (
        <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {exercises.map((e) => {
            const r = fb.exercises[e.id] ?? blank
            return (
              <li key={e.id} className={cx('rounded border px-2 py-1.5', r.score || r.comment ? 'border-accent/40' : 'border-border')}>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="font-mono text-xs text-muted-foreground">{e.id}</span>
                  <span className="flex-1 truncate">{e.name}</span>
                  <Stars size="sm" value={r.score} onChange={(score) => setEx(e.id, { ...r, score })} />
                </div>
                {(r.score > 0 || r.comment) && (
                  <input
                    value={r.comment}
                    onChange={(ev) => setEx(e.id, { ...r, comment: ev.target.value })}
                    placeholder="comentário"
                    className="mt-1 h-7 w-full rounded border border-input bg-background px-2 text-[13px] outline-none focus:border-ring"
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">
          {fb.sentToAgentAt ? (
            <>
              enviado ao agent{' '}
              <Link to={`/works/${fb.sentToWork}`} className="text-primary">
                {fb.sentToWork}
              </Link>{' '}
              {ago(fb.sentToAgentAt)}
              {dirty && ' · mudanças não salvas'}
            </>
          ) : dirty ? (
            'não salvo'
          ) : (
            'salvo'
          )}
        </span>
        <div className="flex gap-2">
          <GuardBtn cap="feedback" note="none" size="sm" disabled={!dirty || !!busy} onClick={() => void act('save', async () => void (await persist()))}>
            {busy === 'save' ? 'salvando…' : 'salvar'}
          </GuardBtn>
          <GuardBtn
            cap="feedback"
            note="none"
            size="sm"
            variant="primary"
            disabled={!workId || count === 0 || !!busy}
            title={!workId ? 'run da versão no ar: gere o run na versão de um trabalho para mandar ao operador' : count === 0 ? 'dê nota ou comentário primeiro' : undefined}
            onClick={() =>
              void act('send', async () => {
                await persist()
                const r = await sendFeedbackToAgent(runId, workId)
                setFb((f) => (f ? { ...f, sentToAgentAt: r.sentAt, sentToWork: r.workId } : f))
                setMsg({ tone: 'ok', text: `run, verificações e feedback enviados à conversa do ${r.workId}` })
              })
            }
          >
            {busy === 'send' ? 'enviando…' : 'enviar ao agent →'}
          </GuardBtn>
        </div>
      </div>
      {!canFeedback && <DenyNote cap="feedback" className="mt-2 block" />}
      {!workId && <div className="mt-2 text-[13px] text-muted-foreground">Run da versão no ar: o feedback fica salvo aqui, mas só um run de trabalho vai para o operador.</div>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <a href={feedbackExportUrl(runId)} download={`feedback-${runId}.json`} className="text-[13px] text-muted-foreground hover:text-foreground">
          ⤓ feedback.json (eval-viewer)
        </a>
        <GuardBtn
          cap="lab:script"
          note="none"
          size="sm"
          disabled={!!busy}
          title="gera um novo run com a mesma entrada, seed, gerador e versão — depois compare com este"
          onClick={() =>
            void act('rerun', async () => {
              const r = await rerunSameSeed(runId)
              navigate(`/runs/${r.runId}`)
            })
          }
        >
          {busy === 'rerun' ? 'gerando…' : '↻ rerun (mesma seed)'}
        </GuardBtn>
      </div>
      {msg && (
        <div role={msg.tone === 'bad' ? 'alert' : 'status'} className={cx('mt-2 text-[13px]', msg.tone === 'bad' ? 'text-bad' : 'text-ok')}>
          {msg.text}
        </div>
      )}
    </Card>
  )
}

function RatingBox({ value, onChange, placeholder }: { value: Rating; onChange: (r: Rating) => void; placeholder: string }) {
  return (
    <div className="space-y-2">
      <Stars value={value.score} onChange={(score) => onChange({ ...value, score })} />
      <textarea
        value={value.comment}
        onChange={(e) => onChange({ ...value, comment: e.target.value })}
        rows={3}
        placeholder={placeholder}
        className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-2 text-[13px] outline-none focus:border-ring"
      />
    </div>
  )
}
