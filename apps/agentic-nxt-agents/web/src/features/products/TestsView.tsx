import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { GuardBtn } from '~/components/access'
import { AskBtn } from '~/components/Assistant'
import { Badge, Btn, Card, Field, inputCls, type Tone } from '~/components/ui'
import { savePreset } from '~/features/lab/api'
import { getRules } from '~/features/rules/api'
import { getQuestions } from '~/features/sync/api'
import type { Question } from '~/features/sync/types'
import { cx, pct } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { getProduct, runTests } from './api'
import type { WeeksRule } from '~/lib/types'
import type { Product, Scenario, TestRow, TestSide, Verdict } from './types'

const VERDICT: Record<Verdict, { tone: Tone; label: string }> = {
  melhorou: { tone: 'ok', label: '▲ melhorou' },
  piorou: { tone: 'bad', label: '▼ piorou' },
  igual: { tone: 'muted', label: '= igual' },
  diferente: { tone: 'info', label: '≠ mudou (sem nota)' },
  pendente: { tone: 'warn', label: '… gerando' },
  falhou: { tone: 'bad', label: '✕ falhou' },
}

const POLL_MS = 2_000
const MAIN = '__main'
const running = (x: { main?: TestSide; work?: TestSide }) => x.main?.status === 'running' || x.work?.status === 'running'
const pending = (rows: TestRow[]) => rows.some((r) => running(r) || !!r.weeks?.some(running))

/** "3 · Testar e comparar": cada cenário do produto no ar (main) × um trabalho, com o veredito. */
export function TestsView({ product: initial }: { product: Product }) {
  const active = initial.works.filter((w) => w.step < 7)
  // `?work=<id>`: atalho "testar com este trabalho" do detalhe já aponta para o worktree
  const [choice, setChoice] = useState<string | undefined>(() => new URLSearchParams(window.location.search).get('work') ?? undefined)
  const wanted = choice === MAIN ? undefined : choice
  const { data, reload } = useApi(() => getProduct(initial.id, wanted), [initial.id, wanted])
  const p = data ?? initial
  const workId = choice === MAIN ? undefined : (choice ?? p.testsWorkId ?? active[0]?.id)
  const rows = p.tests.map((r) => (workId && r.work?.workId !== workId ? { ...r, work: undefined, verdict: undefined, weeks: undefined } : r))

  const [starting, setStarting] = useState(false)
  const [waitFor, setWaitFor] = useState<string[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // semana dos testes: uma semana (S1…SN) ou o ciclo inteiro de cada gerador
  const [weekPick, setWeekPick] = useState('1')
  const { data: rules } = useApi(() => getRules(initial.id), [initial.id])
  // semanas pela regra de cada gerador: N fixo, faixa (os cenários sem duração usam o padrão)
  // ou conforme a data da prova. Semana além do ciclo de um gerador é recusada pelo Lab.
  const weeksOf = (w: WeeksRule | null) => (!w || w.kind === 'race' ? 8 : w.kind === 'fixed' ? w.n : w.default)
  const labelOf = (w: WeeksRule | null) => (!w ? '—' : w.kind === 'race' ? 'até a prova' : w.kind === 'fixed' ? String(w.n) : `${w.min}–${w.max}`)
  const maxWeeks = Math.max(1, ...(rules?.generators ?? []).map((g) => weeksOf(g.weeks)))
  const weekLabels = [...new Set((rules?.generators ?? []).map((g) => labelOf(g.weeks)))].join(' ou ')

  // atualiza enquanto houver run gerando ou run disparado que ainda não apareceu
  const seen = new Set(rows.flatMap((r) => [r.main?.runId, r.work?.runId, ...(r.weeks ?? []).flatMap((w) => [w.main?.runId, w.work?.runId])]))
  const waiting = waitFor.some((id) => !seen.has(id)) || pending(rows)
  useEffect(() => {
    if (!waiting) {
      if (waitFor.length) setWaitFor([])
      return
    }
    const t = setTimeout(reload, POLL_MS)
    return () => clearTimeout(t)
  }, [waiting, data])

  const generateAll = async () => {
    setStarting(true)
    setError(null)
    setNote(null)
    try {
      const r = await runTests(p.id, workId, weekPick === 'ciclo' ? { semanas: Array.from({ length: maxWeeks }, (_, i) => i + 1), cycle: true } : { semanas: [Number(weekPick)] })
      setWaitFor(r.runIds)
      setNote(
        `${r.runIds.length} treino(s) gerando · ${r.scripts.join(', ')}` +
          (r.cycleIds?.length ? ` · ${r.cycleIds.length} ciclo(s) completo(s)` : '') +
          (r.skipped.length ? ` · ${r.skipped.length} cenário(s) sem script: ${r.skipped.map((s) => s.scenario).join(', ')}` : '') +
          (r.errors?.length ? ` · ${r.errors.join('; ')}` : ''),
      )
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setStarting(false)
    }
  }

  const vs = rows.map((r) => r.verdict).filter((v): v is Verdict => !!v)
  const count = (v: Verdict) => vs.filter((x) => x === v).length

  return (
    <div className="space-y-4">
      <Card
        pad={false}
        title={workId ? `Cenários: no ar (main) × trabalho ${workId}` : 'Cenários: no ar (main)'}
        actions={
          <>
            {workId && (
              <span className="mr-2 flex gap-1.5 text-[13px]">
                <Badge tone="ok">{count('melhorou')} melhorou</Badge>
                <Badge tone="bad">{count('piorou')} piorou</Badge>
                <Badge>{count('igual')} igual</Badge>
              </span>
            )}
            {active.length > 0 && (
              <select aria-label="comparar com o trabalho" value={workId ?? MAIN} onChange={(e) => setChoice(e.target.value)} className={cx(inputCls, 'h-8 w-auto py-0 text-[13px]')}>
                {active.map((w) => (
                  <option key={w.id} value={w.id}>
                    × {w.id} · {w.title}
                  </option>
                ))}
                <option value={MAIN}>só no ar (main)</option>
              </select>
            )}
            <GuardBtn cap="lab:script" denied="hide" size="sm" onClick={() => setAdding(!adding)}>
              + cenário
            </GuardBtn>
            <select aria-label="semana dos testes" value={weekPick} onChange={(e) => setWeekPick(e.target.value)} className={cx(inputCls, 'h-8 w-auto py-0 text-[13px]')}>
              {Array.from({ length: maxWeeks }, (_, i) => (
                <option key={i} value={String(i + 1)}>
                  semana S{i + 1}
                </option>
              ))}
              <option value="ciclo">ciclo completo ({weekLabels} semanas)</option>
            </select>
            <GuardBtn cap="lab:script" size="sm" variant="primary" note="right" disabled={starting || waiting} onClick={() => void generateAll()}>
              {starting || waiting ? 'gerando…' : `gerar todos ${workId ? '(main + trabalho)' : ''}`}
            </GuardBtn>
          </>
        }
      >
        {(note || error) && (
          <div role="status" className={cx('border-b border-border px-4 py-2 text-[13px]', error ? 'text-bad' : 'text-muted-foreground')}>
            {error ?? note}
          </div>
        )}
        {adding && (
          <NewScenario
            product={p}
            onSaved={(s) => {
              setAdding(false)
              setNote(`cenário “${s.label}” salvo`)
              reload()
            }}
            onCancel={() => setAdding(false)}
          />
        )}
        <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[15px]">
          <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">cenário (respostas da anamnese)</th>
              <th className="px-2 py-2 text-right font-medium">no ar</th>
              {workId && <th className="px-2 py-2 text-right font-medium">{workId}</th>}
              {workId && <th className="px-2 py-2 font-medium">resultado</th>}
              <th className="px-4 py-2 text-right font-medium" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = r.verdict
              const d = r.main?.score != null && r.work?.score != null ? r.work.score - r.main.score : null
              return (
                <Fragment key={r.scenario.id}>
                <tr className={cx('border-b border-border/60 last:border-0', v === 'piorou' && 'bg-bad/5')}>
                  <td className="px-4 py-2.5">
                    {r.scenario.label}
                    {(r.work ?? r.main)?.semana != null && !(r.weeks && r.weeks.length > 1) && <span className="ml-1.5 text-[13px] text-muted-foreground">· S{(r.work ?? r.main)!.semana}</span>}
                    {r.weeks && r.weeks.length > 1 && <span className="ml-1.5 text-[13px] text-muted-foreground">· {r.weeks.length} semanas</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[13px]">
                    <Side side={r.main} />
                  </td>
                  {workId && (
                    <td className="px-2 py-2.5 text-right font-mono text-[13px]">
                      <Side side={r.work} />
                    </td>
                  )}
                  {workId && (
                    <td className="px-2 py-2.5">
                      {v && (
                        <Badge tone={VERDICT[v].tone}>
                          {VERDICT[v].label}
                          {d != null && (v === 'melhorou' || v === 'piorou') && ` ${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))}`}
                        </Badge>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right">
                    <div className="flex justify-end gap-1.5">
                      {r.cycleId && (
                        <Link to={`/cycles/${r.cycleId}${r.work && r.main ? '?compare=1' : ''}`}>
                          <Btn size="sm" variant="ghost">
                            ver ciclo
                          </Btn>
                        </Link>
                      )}
                      {(r.work ?? r.main) && (
                        <Link to={r.work && r.main ? `/runs/${r.work.runId}?compare=${r.main.runId}` : `/runs/${(r.work ?? r.main)!.runId}`}>
                          <Btn size="sm" variant="ghost">
                            {r.work && r.main ? 'comparar lado a lado' : 'ver treino'}
                          </Btn>
                        </Link>
                      )}
                      {v === 'piorou' && (
                        <AskBtn
                          size="sm"
                          variant="danger"
                          denied="hide"
                          ctx={{
                            product: p.id,
                            workId,
                            about: `cenário: ${r.scenario.label}`,
                            draft: `O cenário “${r.scenario.label}” piorou no ${workId}: no ar ${pct(r.main!.score ?? 0)} → trabalho ${pct(r.work!.score ?? 0)} (runs ${r.main!.runId} × ${r.work!.runId}). Investigar e corrigir.`,
                          }}
                        >
                          pedir correção
                        </AskBtn>
                      )}
                    </div>
                  </td>
                </tr>
                {r.weeks && r.weeks.length > 1 && r.weeks.map((w) => <WeekRow key={w.semana} w={w} compare={!!workId} />)}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        </div>
      </Card>
    </div>
  )
}

/** Uma semana do lote (no ar × trabalho por cenário e semana). */
function WeekRow({ w, compare }: { w: NonNullable<TestRow['weeks']>[number]; compare: boolean }) {
  const d = w.main?.score != null && w.work?.score != null ? w.work.score - w.main.score : null
  return (
    <tr className={cx('border-b border-border/40 bg-background/40 text-[13px] last:border-0', w.verdict === 'piorou' && 'bg-bad/5')}>
      <td className="py-1.5 pr-4 pl-8 text-muted-foreground">↳ S{w.semana}</td>
      <td className="px-2 py-1.5 text-right font-mono">
        <Side side={w.main} />
      </td>
      {compare && (
        <td className="px-2 py-1.5 text-right font-mono">
          <Side side={w.work} />
        </td>
      )}
      {compare && (
        <td className="px-2 py-1.5">
          {w.verdict && (
            <Badge tone={VERDICT[w.verdict].tone}>
              {VERDICT[w.verdict].label}
              {d != null && (w.verdict === 'melhorou' || w.verdict === 'piorou') && ` ${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))}`}
            </Badge>
          )}
        </td>
      )}
      <td className="px-4 py-1.5 text-right">
        {w.main && w.work && (
          <Link to={`/runs/${w.work.runId}?compare=${w.main.runId}`} className="text-primary hover:underline">
            comparar
          </Link>
        )}
      </td>
    </tr>
  )
}

function Side({ side }: { side?: TestSide }) {
  if (!side) return <span className="text-muted-foreground">—</span>
  if (side.status === 'running') return <span className="text-warn">gerando…</span>
  if (side.status === 'failed')
    return (
      <Link to={`/runs/${side.runId}`} className="text-bad hover:underline">
        falhou
      </Link>
    )
  return (
    <Link to={`/runs/${side.runId}`} className="hover:text-primary">
      {side.score != null ? pct(side.score) : 'sem nota'}
    </Link>
  )
}

const ADDONS = [
  { key: 'includeWarmup', label: 'aquecimento' },
  { key: 'includeMobility', label: 'mobilidade' },
] as const

/** "+ cenário": respostas guiadas pelas perguntas do produto, salvas como preset do Lab. */
function NewScenario({ product, onSaved, onCancel }: { product: Product; onSaved: (s: { label: string }) => void; onCancel: () => void }) {
  const { data: qs } = useApi(() => getQuestions(product.id), [product.id])
  const first = product.scenarios[0]
  const [label, setLabel] = useState('')
  const [answers, setAnswers] = useState<Scenario['answers']>(first?.answers ?? {})
  const [flags, setFlags] = useState<Scenario['flags']>(first?.flags ?? {})
  const [error, setError] = useState<string | null>(null)
  const addons = product.flow.nodes.some((n) => n.onlyIf)

  const save = async () => {
    setError(null)
    try {
      await savePreset({ product: product.id, label: label.trim(), answers, flags })
      onSaved({ label: label.trim() })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="space-y-3 border-b border-border bg-muted/20 px-4 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Nome do cenário">
          <input aria-label="nome do cenário" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: Iniciante · 4x · com aquecimento" className={cx(inputCls, 'w-80')} />
        </Field>
        <Field label="Partir das respostas de">
          <select
            aria-label="partir das respostas de"
            className={cx(inputCls, 'w-72')}
            onChange={(e) => {
              const s = product.scenarios.find((x) => x.id === e.target.value)
              if (s) {
                setAnswers(s.answers)
                setFlags(s.flags)
              }
            }}
          >
            {product.scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {(qs?.questions ?? []).map((q) => (
          <Answer key={q.key} q={q} value={answers[q.key]} onChange={(v) => setAnswers({ ...answers, [q.key]: v })} />
        ))}
      </div>
      {addons && (
        <div className="flex gap-4 text-[13px]">
          {ADDONS.map((a) => (
            <label key={a.key} className="flex items-center gap-1.5">
              <input type="checkbox" checked={!!flags[a.key]} onChange={(e) => setFlags({ ...flags, [a.key]: e.target.checked })} className="accent-[var(--primary)]" />
              {a.label}
            </label>
          ))}
        </div>
      )}
      {error && <div className="text-[13px] text-bad">{error}</div>}
      <div className="flex gap-2">
        <Btn size="sm" variant="primary" disabled={!label.trim()} onClick={() => void save()}>
          salvar cenário
        </Btn>
        <Btn size="sm" variant="ghost" onClick={onCancel}>
          cancelar
        </Btn>
      </div>
    </div>
  )
}

function Answer({ q, value, onChange }: { q: Question; value?: string | string[]; onChange: (v: string | string[]) => void }) {
  if (q.kind === 'multi') {
    const cur = Array.isArray(value) ? value : []
    return (
      <Field label={q.title}>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
          {q.options.map((o) => (
            <label key={o.value} className="flex items-center gap-1">
              <input type="checkbox" checked={cur.includes(o.value)} onChange={() => onChange(cur.includes(o.value) ? cur.filter((x) => x !== o.value) : [...cur, o.value])} className="accent-[var(--primary)]" />
              {o.label}
            </label>
          ))}
        </div>
      </Field>
    )
  }
  const cur = typeof value === 'string' ? value : ''
  return (
    <Field label={q.title}>
      {q.options.length ? (
        <select aria-label={q.title} value={cur} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          <option value="">—</option>
          {q.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input aria-label={q.title} type={q.kind === 'date' ? 'date' : 'text'} value={cur} onChange={(e) => onChange(e.target.value)} className={inputCls} />
      )}
    </Field>
  )
}
