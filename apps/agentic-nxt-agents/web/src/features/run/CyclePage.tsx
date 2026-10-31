// Run → "Ciclo": as N semanas do mesmo aluno com a mesma seed. Linha do tempo (deload em
// destaque), cards de cada semana (os do app, sem redesenho), progressão por exercício,
// validações do ciclo e a comparação no ar × trabalho do ciclo inteiro.
import { Fragment, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, Loading, Mono, Tabs, type Tone } from '~/components/ui'
import { ago, cx, ms, pct, usd } from '~/lib/format'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getCycle, listCycles } from './api'
import { PhoneFrame, WorkoutCards } from './AppCards'
import type { Cycle, CycleMismatch, CycleVerdict, CycleWeek } from './types'

const dayLetter = (name: string) => name.match(/^DIA\s+(\w)/)?.[1] ?? '?'
const VERDICT: Record<CycleVerdict, { tone: Tone; label: string }> = {
  melhorou: { tone: 'ok', label: '▲ melhorou' },
  piorou: { tone: 'bad', label: '▼ piorou' },
  igual: { tone: 'muted', label: '= igual' },
  diferente: { tone: 'info', label: '≠ mudou (sem nota)' },
  pendente: { tone: 'warn', label: '… gerando' },
  falhou: { tone: 'bad', label: '✕ falhou' },
}
const FIELD = { sets: 'séries', reps: 'reps', rir: 'RIR' } as const
/** Sessões da semana; vazio enquanto gera ou se o run falhou. */
const days = (w?: CycleWeek) => w?.json?.workouts ?? []
const POLL_MS = 2_000

/** `/cycles/latest`: abre o ciclo mais recente. */
function LatestCycle() {
  const navigate = useNavigate()
  const { data } = useApi(listCycles)
  useEffect(() => {
    const last = data?.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (last) navigate(`/cycles/${last.id}`, { replace: true })
  }, [data, navigate])
  return <Loading />
}

export function CyclePage() {
  const { id = '' } = useParams()
  if (id === 'latest') return <LatestCycle />
  return <CycleView key={id} id={id} />
}

function CycleView({ id }: { id: string }) {
  const { data: c, error, reload } = useApi(() => getCycle(id), [id])
  const [params, setParams] = useSearchParams()
  const ask = useAsk()
  const semana = Number(params.get('semana') ?? 1)
  const compare = params.get('compare') === '1'
  const [day, setDay] = useState<number | null>(null)
  // ciclo recém-disparado no Lab: atualiza enquanto alguma semana estiver gerando
  const generating = !!c && [...c.weeks, ...(c.compare?.weeks ?? [])].some((w) => w.status === 'running')
  useEffect(() => {
    if (!generating) return
    const t = setTimeout(reload, POLL_MS)
    return () => clearTimeout(t)
  }, [generating, c])
  if (error) return <Card title={`Não deu para abrir o ciclo ${id}`}><div className="text-bad">{error}</div></Card>
  if (!c) return <Loading />
  const set = (k: string, v: string | null) => setParams((p) => (v == null ? p.delete(k) : p.set(k, v), p), { replace: true })
  const week = c.weeks.find((w) => w.semana === semana) ?? c.weeks[0]
  const other = c.compare?.weeks.find((w) => w.semana === week.semana)
  const sessionDay = day ?? days(week)[0]?.sessionDay ?? 1
  const failed = c.checks.filter((x) => !x.passed).length

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to="/lab" className="text-[13px] text-muted-foreground hover:text-foreground">
            ← Testar
          </Link>
          <h1 className="mt-1 font-display text-[24px] font-bold md:text-[28px]">
            <span className="mr-2 font-mono text-[17px] text-muted-foreground">{c.id}</span>
            Ciclo · {c.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <Link to={`/products/${c.product}?tab=regras&gen=${c.generator}`}>
              <Badge tone="info">
                {PRODUCTS[c.product].icon} {PRODUCTS[c.product].name}
              </Badge>
            </Link>
            <Badge tone={c.target.kind === 'mastra' ? 'accent' : 'info'}>{c.target.kind}</Badge>
            <Mono>{c.target.id}</Mono>
            {c.source.kind === 'main' ? <Badge tone="ok">origem: no ar (main)</Badge> : <Badge tone="warn">origem: trabalho 🔧 {c.source.workId}</Badge>}
            <span>
              · {c.weeks.length} semanas · seed <span className="font-mono text-foreground">{c.seed}</span> (a mesma em todas)
            </span>
            <span>
              · duração {ms(c.durationMs)} · custo real {usd(c.costUsd)}
            </span>
            {generating && <Badge tone="warn">gerando…</Badge>}
            <span>· {ago(c.createdAt)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.compare && (
            <Tabs<string>
              value={compare ? '1' : '0'}
              onChange={(v) => set('compare', v === '1' ? '1' : null)}
              items={[
                { value: '0', label: 'só no ar' },
                { value: '1', label: `no ar × ${c.compare.workId}` },
              ]}
            />
          )}
          <Btn variant="primary" onClick={() => ask({ product: c.product, about: `ciclo ${c.id}`, draft: `No ciclo ${c.id} (${c.title}), quero…` })}>
            💬 pedir ajuste
          </Btn>
        </div>
      </div>

      <Timeline c={c} current={week.semana} onPick={(n) => set('semana', String(n))} />

      <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[auto_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Tabs<string> value={String(week.semana)} onChange={(v) => set('semana', v)} items={c.weeks.map((w) => ({ value: String(w.semana), label: `S${w.semana}${w.deload ? ' · deload' : ''}` }))} />
            <div className="flex gap-1" role="tablist" aria-label="dias">
              {days(week).map((w) => (
                <button
                  key={w.sessionDay}
                  type="button"
                  role="tab"
                  aria-selected={w.sessionDay === sessionDay}
                  onClick={() => setDay(w.sessionDay)}
                  className={cx('rounded-md border px-2.5 py-1 text-[13px]', w.sessionDay === sessionDay ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}
                >
                  <b className="font-display">DIA {dayLetter(w.name)}</b>
                </button>
              ))}
            </div>
          </div>
          <div className={cx('flex flex-wrap gap-5', compare && other && 'xl:flex-nowrap')}>
            <WeekCards week={week} sessionDay={sessionDay} label={compare && other ? `− no ar · ${week.runId}` : undefined} tone="bad" />
            {compare && other && <WeekCards week={other} sessionDay={sessionDay} label={`+ ${c.compare!.workId} · ${other.runId}`} tone="ok" />}
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          <Card title="Validações do ciclo" actions={<Badge tone={failed ? 'bad' : 'ok'}>{failed ? `${failed} de ${c.checks.length} falharam` : 'tudo confere'}</Badge>} pad={false}>
            <ul className="divide-y divide-border/60">
              {c.checks.map((x) => (
                <li key={x.text} className="flex gap-3 px-4 py-2.5">
                  <span className={cx('mt-0.5 font-bold', x.passed ? 'text-ok' : 'text-bad')}>{x.passed ? '✓' : '✕'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px]">{x.text}</div>
                    <div className={cx('text-[13px]', x.passed ? 'text-muted-foreground' : 'text-bad')}>{x.evidence}</div>
                  </div>
                  {x.weeks && !x.passed && (
                    <div className="flex shrink-0 flex-wrap gap-1">
                      {x.weeks.map((n) => (
                        <button key={n} type="button" onClick={() => set('semana', String(n))} className="rounded border border-bad/40 px-1.5 text-[13px] text-bad hover:bg-bad/10">
                          S{n}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {failed > 0 && (
              <div className="flex justify-end border-t border-border px-4 py-2.5">
                <Link to={`/products/${c.product}?tab=regras&gen=${c.generator}#periodizacao`}>
                  <Btn size="sm">ver a periodização nas Regras →</Btn>
                </Link>
              </div>
            )}
          </Card>
          {c.compare && <CompareCard c={c} onPick={(n) => (set('semana', String(n)), set('compare', '1'))} />}
        </div>
      </div>

      <Progression c={c} compare={compare} current={week.semana} />
    </>
  )
}

// --- linha do tempo ------------------------------------------------------------------

function Timeline({ c, current, onPick }: { c: Cycle; current: number; onPick: (n: number) => void }) {
  const bad = new Set(c.mismatches.map((m) => m.semana))
  return (
    <div className="overflow-x-auto pb-1">
      <ol className="flex min-w-[680px] gap-1.5">
        {c.weeks.map((w) => {
          const s = days(w)[0]?.exercises.find((e) => e.rer)
          return (
            <li key={w.semana} className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onPick(w.semana)}
                className={cx(
                  'w-full rounded-lg border px-3 py-2 text-left transition-colors',
                  w.deload ? 'border-info/50 bg-info/15' : 'border-border bg-card',
                  current === w.semana && 'ring-2 ring-primary',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xl font-bold">S{w.semana}</span>
                  <span className="flex gap-1">
                    {w.deload && <Badge tone="info">deload</Badge>}
                    {w.status === 'running' ? <Badge tone="warn">…</Badge> : w.status === 'failed' ? <Badge tone="bad">✕ falhou</Badge> : bad.has(w.semana) ? <Badge tone="bad">✕{w.deload ? '' : ' regra'}</Badge> : <Badge tone="ok">✓</Badge>}
                  </span>
                </div>
                <div className="truncate text-[13px] font-medium">{w.fase}</div>
                <div className="mt-0.5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>RIR {s?.rer ?? '—'}</span>
                  <span className={cx('font-mono', (w.passRate ?? 1) < 1 ? 'text-warn' : 'text-ok')}>{w.passRate != null ? pct(w.passRate) : '—'}</span>
                </div>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// --- cards da semana (os do app) -------------------------------------------------------

function WeekCards({ week, sessionDay, label, tone }: { week: CycleWeek; sessionDay: number; label?: string; tone: 'ok' | 'bad' }) {
  const w = days(week).find((x) => x.sessionDay === sessionDay)
  const body = w ? (
    <WorkoutCards workout={w} runId={week.runId} />
  ) : (
    <div className="p-6 text-muted-foreground">{week.status === 'running' ? 'gerando…' : week.status === 'failed' ? 'o run desta semana falhou' : 'sem este dia'}</div>
  )
  return (
    <div className="w-full min-w-0 md:w-[390px]">
      {label && <div className={cx('mb-1 truncate text-center font-mono text-[13px]', tone === 'ok' ? 'text-ok' : 'text-bad')}>{label}</div>}
      <div className="hidden md:block">
        <PhoneFrame>{body}</PhoneFrame>
      </div>
      {/* celular: o card do app ocupa a largura toda, sem a moldura */}
      <div className="phone-frame relative h-[640px] overflow-hidden rounded-lg border border-border bg-background md:hidden">
        <div className="h-full overflow-y-auto">{body}</div>
      </div>
      <div className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <span className="font-mono">@nxt/workouts-core</span> WorkoutView ·
        <Link to={`/runs/${week.runId}`} className="text-primary hover:underline">
          abrir run {week.runId}
        </Link>
      </div>
    </div>
  )
}

// --- comparação do ciclo inteiro ---------------------------------------------------------

function CompareCard({ c, onPick }: { c: Cycle; onPick: (n: number) => void }) {
  const cmp = c.compare!
  const n = (v: CycleVerdict) => cmp.rows.filter((r) => r.verdict === v).length
  return (
    <Card
      pad={false}
      title={`No ar × ${cmp.workId} · ciclo inteiro`}
      actions={
        <span className="flex flex-wrap gap-1.5 text-[13px]">
          <Badge tone="ok">{n('melhorou')} melhorou</Badge>
          <Badge tone="bad">{n('piorou')} piorou</Badge>
          <Badge>{n('igual')} igual</Badge>
        </span>
      }
    >
      <div className="border-b border-border px-4 py-2 text-[13px] text-muted-foreground">
        <Link to={`/works/${cmp.workId}`} className="text-warn hover:underline">
          🔧 {cmp.workId}
        </Link>{' '}
        · {cmp.title} · mesma seed, mesmas respostas
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[15px]">
          <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">semana</th>
              <th className="px-2 py-2 text-right font-medium">no ar</th>
              <th className="px-2 py-2 text-right font-medium">{cmp.workId}</th>
              <th className="px-2 py-2 font-medium">o que mudou</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {cmp.rows.map((r) => (
              <tr key={r.semana} className={cx('border-b border-border/60 align-top last:border-0', r.verdict === 'piorou' && 'bg-bad/5')}>
                <td className="px-4 py-2">
                  <button type="button" onClick={() => onPick(r.semana)} className="font-display font-bold hover:text-primary">
                    S{r.semana}
                  </button>{' '}
                  <span className="text-[13px] text-muted-foreground">{c.weeks[r.semana - 1]?.fase}</span>
                </td>
                <td className="px-2 py-2 text-right font-mono text-[13px]">{r.main.score != null ? pct(r.main.score) : '—'}</td>
                <td className="px-2 py-2 text-right font-mono text-[13px]">{r.work.score != null ? pct(r.work.score) : '—'}</td>
                <td className="px-2 py-2 text-[13px]">{r.changes.length ? r.changes.join(' · ') : <span className="text-muted-foreground">idêntico</span>}</td>
                <td className="px-4 py-2 text-right">
                  <Badge tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// --- progressão por exercício --------------------------------------------------------------

function Progression({ c, compare, current }: { c: Cycle; compare: boolean; current: number }) {
  const miss = new Map<string, CycleMismatch[]>()
  for (const m of c.mismatches) {
    const k = `${m.semana}|${m.exercise}`
    miss.set(k, [...(miss.get(k) ?? []), m])
  }
  const dayList = days(c.weeks.find((w) => days(w).length))
  const cell = (w: CycleWeek, di: number, ei: number) => days(w)[di]?.exercises[ei]
  return (
    <Card className="mt-5" pad={false} title="Progressão por exercício · séries × reps · RIR" actions={<span className="text-[13px] text-muted-foreground">vermelho = fora da periodização (o que veio · o que a regra pede){compare && c.compare ? ` · verde = o valor no ${c.compare.workId}, ao lado do no ar` : ''}</span>}>
      {!dayList.length && <div className="p-4 text-[13px] text-muted-foreground">—</div>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead>
            <tr className="border-b border-border text-left uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-2 font-medium">exercício</th>
              <th className="w-12 px-2 py-2 font-medium">tier</th>
              {c.weeks.map((w) => (
                <th key={w.semana} className={cx('px-2 py-2 text-center font-medium', w.deload && 'bg-info/10', w.semana === current && 'text-primary')}>
                  S{w.semana}
                  <div className="font-normal normal-case tracking-normal text-muted-foreground/80">{w.deload ? 'deload' : w.fase.split(' ')[0]}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dayList.map((d, di) => (
              <Fragment key={d.sessionDay}>
                <tr className="bg-background/60">
                  <td colSpan={2 + c.weeks.length} className="px-4 py-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
                    {d.name.split(' - ').slice(0, 3).join(' · ')}
                  </td>
                </tr>
                {d.exercises.map((e, ei) => {
                  const tier = c.slotTiers[`${d.sessionDay}-${ei}`] ?? '—'
                  return (
                    <tr key={e.id} className="border-b border-border/50 last:border-0">
                      <td className="px-4 py-1.5 text-[15px]">
                        {e.name}
                        {e.type === 'superset' && <span className="ml-1.5 text-xs text-muted-foreground">bi-set</span>}
                      </td>
                      <td className="px-2 py-1.5">
                        <Badge tone={tier === 'S' ? 'accent' : tier === 'A' ? 'info' : 'muted'}>{tier}</Badge>
                      </td>
                      {c.weeks.map((w) => {
                        const x = cell(w, di, ei)
                        const bad = miss.get(`${w.semana}|${e.name}`)
                        const o = compare ? c.compare?.weeks.find((y) => y.semana === w.semana) : undefined
                        const ox = o ? cell(o, di, ei) : undefined
                        const changed = ox && x && (ox.sets !== x.sets || ox.reps !== x.reps || ox.rer !== x.rer)
                        return (
                          <td key={w.semana} title={bad?.map((m) => `${FIELD[m.field]}: veio ${m.got}, a regra pede ${m.want}`).join(' · ')} className={cx('px-2 py-1.5 text-center font-mono', w.deload && 'bg-info/10')}>
                            <div className="flex flex-col items-center gap-0.5 md:flex-row md:justify-center md:gap-2">
                              <span className={cx('whitespace-nowrap rounded px-1', bad && 'border border-bad/40 bg-bad/15 text-bad')}>
                                {x ? `${x.sets}×${x.reps}` : '—'}
                                {x?.rer && <span className={cx('ml-1', !bad && 'text-muted-foreground')}>· {x.rer}</span>}
                              </span>
                              {changed && (
                                <span className="whitespace-nowrap rounded border border-ok/40 bg-ok/10 px-1 text-ok" title={`no ${c.compare?.workId}`}>
                                  {ox.sets}×{ox.reps}
                                  {ox.rer && ` · ${ox.rer}`}
                                </span>
                              )}
                            </div>
                            {bad?.map((m) => (
                              <div key={m.field} className="mt-0.5 whitespace-nowrap font-sans text-[12px] text-bad">
                                {FIELD[m.field]} {m.got} · regra {m.want}
                              </div>
                            ))}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
