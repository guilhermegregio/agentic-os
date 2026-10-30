import { useEffect, useState } from 'react'
import { Btn, Card, Stars, Tabs } from '~/components/ui'
import { cx } from '~/lib/format'
import type { PlanExercise } from '~/lib/types'
import { getFeedback, saveFeedback, sendFeedbackToAgent } from './api'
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
  const [fb, setFb] = useState<RunFeedback | null>(null)
  const [scope, setScope] = useState<Scope>('run')
  const [sent, setSent] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    void getFeedback(runId).then(setFb)
  }, [runId])
  if (!fb) return <Card title="Feedback">…</Card>

  const update = (fn: (f: RunFeedback) => RunFeedback) => {
    setFb(fn(fb))
    setDirty(true)
  }
  const setDay = (r: Rating) => update((f) => ({ ...f, days: { ...f.days, [sessionDay]: r } }))
  const setEx = (id: string, r: Rating) => update((f) => ({ ...f, exercises: { ...f.exercises, [id]: r } }))
  const count = Object.values(fb.days).filter((r) => r.score).length + Object.values(fb.exercises).filter((r) => r.score).length + (fb.run.score ? 1 : 0)

  return (
    <Card
      title={`Feedback · ${count} nota(s)`}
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
          <div className="mb-2 text-xs text-muted-foreground">{dayLabel}</div>
          <RatingBox value={fb.days[sessionDay] ?? blank} onChange={setDay} placeholder="O que ajustar neste dia…" />
        </>
      )}
      {scope === 'exercise' && (
        <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {exercises.map((e) => {
            const r = fb.exercises[e.id] ?? blank
            return (
              <li key={e.id} className={cx('rounded border px-2 py-1.5', r.score || r.comment ? 'border-accent/40' : 'border-border')}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-[10px] text-muted-foreground">{e.id}</span>
                  <span className="flex-1 truncate">{e.name}</span>
                  <Stars size="sm" value={r.score} onChange={(score) => setEx(e.id, { ...r, score })} />
                </div>
                {(r.score > 0 || r.comment) && (
                  <input
                    value={r.comment}
                    onChange={(ev) => setEx(e.id, { ...r, comment: ev.target.value })}
                    placeholder="comentário"
                    className="mt-1 h-7 w-full rounded border border-input bg-background px-2 text-xs outline-none focus:border-ring"
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">{sent ? `enviado ao agent (${sent})` : dirty ? 'não salvo' : 'salvo'}</span>
        <div className="flex gap-2">
          <Btn
            size="sm"
            disabled={!dirty}
            onClick={async () => {
              await saveFeedback(fb)
              setDirty(false)
            }}
          >
            salvar
          </Btn>
          <Btn
            size="sm"
            variant="primary"
            onClick={async () => {
              await saveFeedback(fb)
              setDirty(false)
              const r = await sendFeedbackToAgent(runId, workId)
              setSent(r.workId)
            }}
          >
            enviar ao agent →
          </Btn>
        </div>
      </div>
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
        className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-2 text-xs outline-none focus:border-ring"
      />
    </div>
  )
}
