import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Badge, Btn, Loading, Mono, Tabs } from '~/components/ui'
import { FeedbackPanel } from '~/features/feedback/FeedbackPanel'
import { ago, cx, ms, usd } from '~/lib/format'
import { PRODUCTS, type Run } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getRun, listRuns } from './api'
import { AppCards } from './AppCards'
import { ComparePane } from './ComparePane'
import { sliceDay, weekHeader } from './markdown'
import { MarkdownPane } from './MarkdownPane'
import { ValidationPanel } from './ValidationPanel'

type Section = 'warmup' | 'workouts' | 'mobility'
type Side = 'markdown' | 'week' | 'compare'

const sectionLabel: Record<Section, string> = { warmup: 'Warmup', workouts: 'Exercícios', mobility: 'Mobility' }
const dayLetter = (name: string) => name.match(/^DIA\s+(\w)/)?.[1] ?? '?'

export function RunPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data: run, loading } = useApi(() => getRun(id), [id])
  const { data: all } = useApi(listRuns)
  const [day, setDay] = useState(1)
  const [section, setSection] = useState<Section>('workouts')
  const [side, setSide] = useState<Side>('markdown')
  const [other, setOther] = useState<Run | null>(null)
  const [otherId, setOtherId] = useState<string>('')

  useEffect(() => {
    if (run) setDay(run.json.workouts[0]?.sessionDay ?? 1)
  }, [run])
  useEffect(() => {
    if (otherId) void getRun(otherId).then(setOther)
  }, [otherId])

  if (loading || !run) return <Loading />
  const sections = (['warmup', 'workouts', 'mobility'] as Section[]).filter((s) => run.json[s]?.length)
  const sec = sections.includes(section) ? section : 'workouts'
  const workout = run.json[sec]?.find((w) => w.sessionDay === day) ?? run.json.workouts[0]
  const main = run.json.workouts.find((w) => w.sessionDay === day) ?? run.json.workouts[0]
  const m = run.json.metadata
  const candidates = (all ?? []).filter((r) => r.id !== run.id && r.status === 'ok')

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/lab" className="text-xs text-muted-foreground hover:text-foreground">
            ← Testar
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold">
            <span className="mr-2 font-mono text-base text-muted-foreground">{run.id}</span>
            Semana {m.semana} · {m.fase}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link to={`/products/${run.input.product}`}>
              <Badge tone="info">
                {PRODUCTS[run.input.product].icon} {PRODUCTS[run.input.product].name}
              </Badge>
            </Link>
            <Badge tone={run.target.kind === 'mastra' ? 'accent' : 'info'}>{run.target.kind}</Badge>
            <Mono>{run.target.id}</Mono>
            <span>·</span>
            {run.source.kind === 'worktree' ? (
              <Link to={`/works/${run.source.workId}`}>
                <Badge tone="warn">🔧 trabalho {run.source.workId}</Badge>
              </Link>
            ) : (
              <Badge tone="ok">no ar (main)</Badge>
            )}
            <span>· {m.variacao} · {m.freq}x/sem · {m.tempo} min</span>
            <span>· seed <span className="font-mono text-foreground">{run.seed}</span></span>
            <span>· {ms(run.durationMs)} · {usd(run.costUsd)}</span>
            <span>
              ·{' '}
              {Object.entries(run.shas).map(([k, v]) => (
                <span key={k} className="mr-1.5 font-mono">
                  {k}@{v}
                </span>
              ))}
            </span>
            <span>· {ago(run.createdAt)}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={otherId}
            onChange={(e) => {
              setOtherId(e.target.value)
              if (e.target.value) setSide('compare')
            }}
            className="h-9 rounded-md border border-input bg-secondary px-2 text-sm"
          >
            <option value="">comparar com…</option>
            {candidates.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} · {r.target.id} · seed {r.seed}
                {r.seed === run.seed ? ' (mesma seed)' : ''}
              </option>
            ))}
          </select>
          <Btn onClick={() => navigate('/lab')}>↻ rerun (mesma seed)</Btn>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          {run.json.workouts.map((w) => (
            <button
              key={w.sessionDay}
              type="button"
              onClick={() => setDay(w.sessionDay)}
              className={cx(
                'rounded-md border px-3 py-1.5 text-left text-xs transition-colors',
                w.sessionDay === day ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="font-display text-sm font-bold">DIA {dayLetter(w.name)}</span>
              <span className="ml-2">{w.name.split(' - ').slice(1, 3).join(' · ')}</span>
            </button>
          ))}
        </div>
        {sections.length > 1 && (
          <Tabs<Section> value={sec} onChange={setSection} items={sections.map((s) => ({ value: s, label: sectionLabel[s] }))} />
        )}
      </div>

      <div className="grid grid-cols-[390px_minmax(0,1fr)_360px] items-start gap-5">
        <div>
          <AppCards workout={workout} runId={run.id} />
          <div className="mt-2 text-center text-[10px] text-muted-foreground">
            <span className="font-mono">@nxt/workouts-core</span> WorkoutView · {import.meta.env.VITE_NXT_APP_ROOT}
            {sec !== 'workouts' && <div className="text-warn">o app hoje só lê `workouts` do parsed_data; {sectionLabel[sec]} é prévia</div>}
          </div>
        </div>

        <section className="flex h-[780px] flex-col overflow-hidden rounded-lg border border-border bg-card">
          <header className="flex items-center justify-between border-b border-border px-3 py-2">
            <Tabs<Side>
              value={side}
              onChange={setSide}
              items={[
                { value: 'markdown', label: 'markdown do dia' },
                { value: 'week', label: 'semana inteira' },
                { value: 'compare', label: 'comparar' },
              ]}
            />
            <span className="font-mono text-[10px] text-muted-foreground">{run.markdown.split('\n').length} linhas</span>
          </header>
          <div className="min-h-0 flex-1">
            {side === 'markdown' && <MarkdownPane text={`${weekHeader(run.markdown)}\n\n${sliceDay(run.markdown, day)}`} />}
            {side === 'week' && <MarkdownPane text={run.markdown} />}
            {side === 'compare' &&
              (other ? (
                <ComparePane a={run} b={other} sessionDay={day} section={sec} />
              ) : (
                <div className="p-6 text-sm text-muted-foreground">Escolha um run em “comparar com…” (de preferência com a mesma seed).</div>
              ))}
          </div>
        </section>

        <div className="space-y-4">
          <ValidationPanel runId={run.id} />
          <FeedbackPanel runId={run.id} workId={run.source.workId} sessionDay={day} dayLabel={main.name} exercises={main.exercises} />
        </div>
      </div>
    </>
  )
}
