import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { GuardBtn } from '~/components/access'
import { Badge, Btn, Card, Empty, Loading, Mono, Tabs } from '~/components/ui'
import { FeedbackPanel } from '~/features/feedback/FeedbackPanel'
import { ago, cx, ms, usd } from '~/lib/format'
import { PRODUCTS, type Run, type RunSummary } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getRun, listRuns, rerunAndCompare } from './api'
import { ComparePane } from './ComparePane'
import { InstructionsPanel } from './InstructionsPanel'
import { sliceDay, sliceSection, weekHeader } from './markdown'
import { MarkdownPane } from './MarkdownPane'
import { checkPlan, instructionsReport, type Section, workoutOf } from './parsed'
import { RunCards } from './RunCards'
import { ValidationPanel } from './ValidationPanel'

type Side = 'markdown' | 'week'
/** Celular / tela estreita: uma coluna por vez. */
type Pane = 'treino' | 'validacao' | 'feedback' | 'markdown'

const sectionLabel: Record<Section, string> = { warmup: 'Warmup', workouts: 'Exercícios', mobility: 'Mobility' }
const dayLetter = (name: string, n: number) => name.match(/^DIA\s+(\w)/)?.[1] ?? String(n)

/** `/runs/latest`: abre o run ok mais recente. */
function LatestRun() {
  const navigate = useNavigate()
  const { data, error } = useApi(listRuns)
  useEffect(() => {
    const last = data?.filter((r) => r.status === 'ok').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (last) navigate(`/runs/${last.id}`, { replace: true })
  }, [data, navigate])
  if (error) return <RunError id="latest" error={error} />
  if (data && !data.some((r) => r.status === 'ok'))
    return (
      <Empty>
        Nenhum run ainda. <Link to="/lab" className="text-primary">Gerar em Testar →</Link>
      </Empty>
    )
  return <Loading />
}

function RunError({ id, error }: { id: string; error: string }) {
  return (
    <Card title={`Não deu para abrir o run ${id}`}>
      <div role="alert" className="text-[15px] text-bad">
        {error}
      </div>
      <Link to="/lab" className="mt-3 inline-block text-[13px] text-primary">
        ← voltar para Testar
      </Link>
    </Card>
  )
}

export function RunPage() {
  const { id = '' } = useParams()
  if (id === 'latest') return <LatestRun />
  return <RunView key={id} id={id} />
}

function RunView({ id }: { id: string }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data: run, loading, error } = useApi(() => getRun(id), [id])
  const { data: all } = useApi(listRuns)
  const [day, setDay] = useState<number | null>(null)
  const [section, setSection] = useState<Section>('workouts')
  const [side, setSide] = useState<Side>('markdown')
  const [showMd, setShowMd] = useState(true)
  const [pane, setPane] = useState<Pane>('treino')
  // `?compare=<id>`: o rerun abre o run novo já comparando com o anterior.
  const [otherId, setOtherId] = useState(params.get('compare') ?? '')
  const [rerun, setRerun] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const [onlySameSeed, setOnlySameSeed] = useState(true)
  const { data: other, error: otherError } = useApi(() => (otherId ? getRun(otherId) : Promise.resolve(null)), [otherId])

  const plan = useMemo(() => (run ? checkPlan(run.json) : null), [run])

  if (error) return <RunError id={id} error={error} />
  if (loading || !run || !plan) return <Loading />

  const current = day ?? plan.days[0]?.sessionDay ?? 1
  const sec = plan.sections.includes(section) ? section : 'workouts'
  const dayMd = sliceDay(run.markdown, current)
  const main = workoutOf(run, 'workouts', current)
  const report = instructionsReport(sliceSection(dayMd, 'workouts') || dayMd, main)
  const m = (run.json as Partial<Run['json']> | null)?.metadata
  const product = PRODUCTS[run.input.product]
  const candidates = (all ?? []).filter((r) => r.id !== run.id && r.status === 'ok')
  const sameSeed = candidates.filter((r) => r.seed === run.seed)
  const otherSeeds = onlySameSeed ? [] : candidates.filter((r) => r.seed !== run.seed)
  const comparing = !!otherId
  const record = run as Run & { status?: string; error?: string; dirty?: string[]; warnings?: string[] }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/lab" className="text-[13px] text-muted-foreground hover:text-foreground">
            ← Testar
          </Link>
          <h1 className="mt-1 font-display text-[24px] font-bold md:text-[28px]">
            <span className="mr-2 font-mono text-[17px] text-muted-foreground">{run.id}</span>
            {m ? `Semana ${m.semana} · ${m.fase}` : 'Run'}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            {product && (
              <Link to={`/products/${run.input.product}`}>
                <Badge tone="info">
                  {product.icon} {product.name}
                </Badge>
              </Link>
            )}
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
            {m && (
              <span>
                · {m.variacao ? `${m.variacao} · ` : ''}
                {m.freq}x/sem · {m.tempo} min
              </span>
            )}
            <span>
              · seed <span className="font-mono text-foreground">{run.seed}</span>
            </span>
            <span>
              · {ms(run.durationMs)} · {usd(run.costUsd)}
            </span>
            <span>
              ·{' '}
              {Object.entries(run.shas).map(([k, v]) => (
                <span key={k} className="mr-1.5 font-mono" title={record.dirty?.includes(k) ? 'tinha mudança não commitada' : undefined}>
                  {k}@{v}
                  {record.dirty?.includes(k) ? '*' : ''}
                </span>
              ))}
            </span>
            <span>· {ago(run.createdAt)}</span>
          </div>
          {record.status === 'failed' && <div className="mt-2 text-[13px] text-bad">run falhou: {record.error}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-[13px] text-muted-foreground">
            <input type="checkbox" checked={onlySameSeed} onChange={(e) => setOnlySameSeed(e.target.checked)} /> só mesma seed
          </label>
          <select
            value={otherId}
            onChange={(e) => setOtherId(e.target.value)}
            className="h-9 max-w-[22rem] rounded-md border border-input bg-secondary px-2 text-[15px] max-md:min-w-0 max-md:flex-1"
            aria-label="comparar com"
          >
            <option value="">comparar com…</option>
            <CandidateGroup label={`mesma seed (${run.seed})`} runs={sameSeed} />
            <CandidateGroup label="outras seeds" runs={otherSeeds} />
          </select>
          {comparing && (
            <Btn variant="ghost" onClick={() => setOtherId('')}>
              ✕ fechar comparação
            </Btn>
          )}
          <GuardBtn
            cap={run.target.kind === 'mastra' ? 'lab:mastra' : 'lab:script'}
            note="none"
            disabled={rerun.busy}
            title="gera um novo run com a mesma entrada, seed, gerador e versão e abre comparando com este"
            onClick={() => {
              setRerun({ busy: true })
              rerunAndCompare(run.id).then(
                (to) => navigate(to),
                (e: unknown) => setRerun({ busy: false, error: e instanceof Error ? e.message : String(e) }),
              )
            }}
          >
            {rerun.busy ? 'gerando…' : '↻ rerun (mesma seed)'}
          </GuardBtn>
          {rerun.error && (
            <div role="alert" className="basis-full text-right text-[13px] text-bad">
              {rerun.error}
            </div>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="dias">
          {plan.days.map((w) => (
            <button
              key={w.sessionDay}
              type="button"
              role="tab"
              aria-selected={w.sessionDay === current}
              onClick={() => setDay(w.sessionDay)}
              className={cx(
                'rounded-md border px-3 py-1.5 text-left text-[13px] transition-colors',
                w.sessionDay === current ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                plan.byDay.has(w.sessionDay) && 'border-bad/50',
              )}
            >
              <span className="font-display text-[15px] font-bold">DIA {dayLetter(w.name, w.sessionDay)}</span>
              <span className="ml-2">{w.name.split(' - ').slice(1, 3).join(' · ')}</span>
              {plan.byDay.has(w.sessionDay) && <span className="ml-1 text-bad">⚠</span>}
            </button>
          ))}
        </div>
        {plan.sections.length > 1 && <Tabs<Section> value={sec} onChange={setSection} items={plan.sections.map((s) => ({ value: s, label: sectionLabel[s] }))} />}
        {plan.problems.length > 0 && <Badge tone="bad">{plan.problems.length} problema(s) de formato</Badge>}
      </div>

      {comparing ? (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[390px_390px_minmax(0,1fr)]">
          <div>
            <div className="mb-1 truncate text-center font-mono text-[13px] text-bad">− {run.id}</div>
            <RunCards run={run} plan={plan} section={sec} day={current} />
          </div>
          <div>
            <div className="mb-1 truncate text-center font-mono text-[13px] text-ok">+ {otherId}</div>
            {otherError ? (
              <RunError id={otherId} error={otherError} />
            ) : other ? (
              <OtherCards run={other} section={sec} day={current} />
            ) : (
              <Loading />
            )}
          </div>
          <section className="flex h-[780px] flex-col overflow-hidden rounded-lg border border-border bg-card">
            {other ? <ComparePane a={run} b={other} sessionDay={current} /> : <Loading />}
          </section>
        </div>
      ) : (
        <>
        <Tabs<Pane>
          className="mb-3 xl:hidden"
          value={pane}
          onChange={setPane}
          items={[
            { value: 'treino', label: 'Treino' },
            { value: 'validacao', label: `Validação${plan.problems.length ? ` (${plan.problems.length})` : ''}` },
            { value: 'feedback', label: 'Feedback' },
            { value: 'markdown', label: 'Markdown' },
          ]}
        />
        <div className={cx('grid grid-cols-1 items-start gap-5', showMd ? 'xl:grid-cols-[390px_minmax(0,1fr)_360px]' : 'xl:grid-cols-[390px_minmax(0,1fr)]')}>
          <div className={cx('max-md:-mx-4', pane !== 'treino' && 'max-xl:hidden')}>
            <RunCards run={run} plan={plan} section={sec} day={current} />
          </div>

          {(showMd || pane === 'markdown') && (
            <section className={cx('flex h-[780px] flex-col overflow-hidden rounded-lg border border-border bg-card max-md:h-[70vh]', pane !== 'markdown' && 'max-xl:hidden', !showMd && 'xl:hidden')}>
              <header className="flex items-center justify-between border-b border-border px-3 py-2">
                <Tabs<Side>
                  value={side}
                  onChange={setSide}
                  items={[
                    { value: 'markdown', label: 'markdown do dia' },
                    { value: 'week', label: 'semana inteira' },
                  ]}
                />
                <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                  {run.markdown.split('\n').length} linhas
                  <Btn size="sm" variant="ghost" onClick={() => setShowMd(false)} title="ocultar markdown">
                    ⇥
                  </Btn>
                </span>
              </header>
              <div className="min-h-0 flex-1">
                {side === 'markdown' ? <MarkdownPane text={`${weekHeader(run.markdown)}\n\n${dayMd}`} /> : <MarkdownPane text={run.markdown} />}
              </div>
            </section>
          )}

          <div className={cx('space-y-4', (pane === 'treino' || pane === 'markdown') && 'max-xl:hidden')}>
            {!showMd && (
              <Btn size="sm" className="max-xl:hidden" onClick={() => setShowMd(true)}>
                ⇤ mostrar markdown ao lado
              </Btn>
            )}
            <div className={cx('space-y-4', pane !== 'validacao' && 'max-xl:hidden')}>
              <InstructionsPanel report={report} />
              <ValidationPanel runId={run.id} />
            </div>
            {main && (
              <div className={cx(pane !== 'feedback' && 'max-xl:hidden')}>
                <FeedbackPanel runId={run.id} workId={run.source.workId} sessionDay={current} dayLabel={main.name} exercises={main.exercises} />
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </>
  )
}

function CandidateGroup({ label, runs }: { label: string; runs: RunSummary[] }) {
  if (!runs.length) return null
  return (
    <optgroup label={label}>
      {runs.map((r) => (
        <option key={r.id} value={r.id}>
          {r.id} · {r.target.id} · seed {r.seed}
          {r.source.kind === 'worktree' ? ` · ${r.source.workId}` : ''}
        </option>
      ))}
    </optgroup>
  )
}

/** Cards do outro run, com a raiz e a checagem de formato dele. */
function OtherCards({ run, section, day }: { run: Run; section: Section; day: number }) {
  const plan = useMemo(() => checkPlan(run.json), [run])
  const has = plan.days.some((d) => d.sessionDay === day)
  if (plan.days.length && !has) return <Empty>{run.id} não tem o dia {day}.</Empty>
  return <RunCards run={run} plan={plan} section={plan.sections.includes(section) ? section : 'workouts'} day={day} />
}
