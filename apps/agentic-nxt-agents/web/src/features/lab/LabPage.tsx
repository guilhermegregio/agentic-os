import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { GuardBtn } from '~/components/access'
import { AskBtn } from '~/components/Assistant'
import { Badge, Btn, Card, Chips, Field, inputCls, Loading, PageHeader, Tabs, type Tone } from '~/components/ui'
import { getProduct } from '~/features/products/api'
import type { Scenario } from '~/features/products/types'
import { getQuestions } from '~/features/sync/api'
import type { Question } from '~/features/sync/types'
import { ago, cx, ms, pct, usd } from '~/lib/format'
import { PRODUCTS, type AnamneseAnswers, type ProductId } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { generate, getCatalog, getCompare, getMastraStatus, listHistory, listPresets, savePreset } from './api'
import type { CompareView, TargetOption, Verdict } from './types'
import { costText, planWeeks } from './weeks'

type Mode = 'single' | 'batch' | 'compare'
const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])

export function LabPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const productId = (params.get('product') as ProductId) ?? 'weight-training'
  const { data: cat } = useApi(getCatalog)
  const { data: hist, reload: reloadHist } = useApi(listHistory)
  const { data: presets, reload: reloadPresets } = useApi(() => listPresets(productId), [productId])
  const { data: qs } = useApi(() => getQuestions(productId), [productId])
  const { data: prod } = useApi(() => getProduct(productId), [productId])

  const targets = (cat?.targets ?? []).filter((t) => t.product === productId)
  const sources = (cat?.sources ?? []).filter((s) => !s.product || s.product === productId)
  const [targetId, setTargetId] = useState('')
  const [sourceKey, setSourceKey] = useState('main')
  const [answers, setAnswers] = useState<AnamneseAnswers>({})
  const [scenarioId, setScenarioId] = useState<string>('')
  const [semana, setSemana] = useState(1)
  const [seed, setSeed] = useState(4242)
  const [flags, setFlags] = useState<Scenario['flags']>({})
  const [mode, setMode] = useState<Mode>('single')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [compareId, setCompareId] = useState<string | null>(null)
  const [cycle, setCycle] = useState(false)
  // Força p/ Corredores: data da prova opcional (mede o ciclo); a Corrida usa a `dataProva` da anamnese
  const [raceDate, setRaceDate] = useState('')

  // trocar de produto reseta alvo/origem e aplica o primeiro cenário
  useEffect(() => {
    setTargetId(targets[0]?.id ?? '')
    setSourceKey(sources.find((s) => s.workId)?.workId ?? 'main')
    const first = prod?.scenarios[0]
    if (first) applyScenario(first)
    setPicked(prod?.scenarios.map((s) => s.id) ?? [])
  }, [productId, cat, prod])

  const applyScenario = (s: Pick<Scenario, 'id' | 'answers' | 'flags'>) => {
    setScenarioId(s.id)
    setAnswers(s.answers)
    setFlags(s.flags)
  }

  const target = targets.find((t) => t.id === targetId)
  const source = sources.find((s) => (s.workId ?? 'main') === sourceKey)
  const { data: mastra } = useApi(() => (target?.kind === 'mastra' ? getMastraStatus(source?.workId) : Promise.resolve(null)), [target?.kind, source?.workId])
  // semanas do ciclo pela regra do gerador (fixo, faixa, data da prova ou modo contínuo)
  const plan = planWeeks(target, targets, answers, raceDate)
  const weeksN = plan.n
  const allWeeks = weeksN ? Array.from({ length: weeksN }, (_, i) => i + 1) : []
  const perWeek = mode === 'single' ? 1 : picked.length * (mode === 'compare' ? 2 : 1)
  const total = perWeek * (cycle ? (weeksN ?? 1) : 1)
  const cost = costText(target?.cost, total)
  const blocked = plan.error ?? (plan.needsDate ? 'informe a data da prova para o gerador contar as semanas' : null)
  useEffect(() => {
    if (weeksN && semana > weeksN) setSemana(1)
  }, [weeksN])

  const request = useMemo(
    () =>
      target && source
        ? {
            target: { kind: target.kind, id: target.id },
            source: source.kind === 'main' ? { kind: 'main' as const } : { kind: 'worktree' as const, workId: source.workId },
            input: { product: productId, anamnese: answers, semana, seed, includeWarmup: !!flags.includeWarmup, includeMobility: !!flags.includeMobility, mobilityMinutes: flags.mobilityMinutes ?? 10 },
            ...(mode !== 'single' || cycle
              ? { batch: { scenarios: mode === 'single' ? [scenarioId] : picked, semanas: cycle ? allWeeks : [semana], compareWithMain: mode === 'compare', ...(cycle ? { cycle: true } : {}) } }
              : {}),
            ...(plan.mode === 'range' && raceDate ? { raceDate } : {}),
          }
        : null,
    [target, source, productId, answers, semana, seed, flags, mode, picked, cycle, weeksN, raceDate, scenarioId, plan.mode],
  )

  if (!cat || !qs || !prod) return <Loading />
  const groups = [...new Set(targets.map((t) => t.group))]
  const sections = [...new Set(qs.questions.map((q) => q.section))]

  return (
    <>
      <PageHeader title="Testar" subtitle="Gerar treinos a partir de respostas da anamnese — no ar (main) ou na cópia de um trabalho — e comparar." />
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {(Object.keys(PRODUCTS) as ProductId[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setParams({ product: id })}
            className={cx('shrink-0 whitespace-nowrap rounded-lg border px-4 py-2 text-[15px]', id === productId ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}
          >
            {PRODUCTS[id].icon} {PRODUCTS[id].name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <Card title="O que rodar">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="gerador" hint={target?.kind === 'mastra' ? 'roda o fluxo inteiro, como o n8n chama (Mastra local, nunca banco de produção)' : 'só o script: mesma seed → mesmo treino'}>
                <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className={inputCls}>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {targets.filter((t) => t.group === g).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
              <Field label="versão" hint={source?.branch ? <span className="font-mono">{source.branch}</span> : 'o que os alunos recebem hoje'}>
                <select value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} className={inputCls}>
                  {sources.map((s) => (
                    <option key={s.workId ?? 'main'} value={s.workId ?? 'main'}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title={`Respostas da anamnese · ${PRODUCTS[productId].name}`} actions={<Badge>{qs.questions.length} perguntas — as mesmas do app</Badge>}>
            <div className="space-y-4">
              {sections.map((sec) => (
                <div key={sec}>
                  <div className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">{sec}</div>
                  <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    {qs.questions
                      .filter((q) => q.section === sec)
                      .map((q) => (
                        <QuestionInput key={q.key} q={q} limits={target?.constraints} value={answers[q.key]} onChange={(v) => setAnswers({ ...answers, [q.key]: v })} />
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title="Semana, seed e opcionais"
            actions={<span className={cx('rounded border px-1.5 py-0.5 text-[13px] font-medium', blocked ? 'border-warn/30 bg-warn/15 text-warn' : 'border-border bg-muted text-muted-foreground')}>{weeksN ? `ciclo de ${weeksN} semanas · ${plan.basis}` : plan.basis}</span>}
          >
            <div className="mb-5 space-y-3 border-b border-border pb-4">
              {target?.weeks === 'race' && plan.mode !== 'continuo' && (
                <Field label="data da prova" hint={weeksN ? `as semanas contam para trás a partir da prova: hoje é a S1 de ${weeksN}` : 'modo prova: o gerador conta as semanas até a data'}>
                  <input
                    type="date"
                    aria-label="data da prova"
                    value={typeof answers.dataProva === 'string' ? answers.dataProva : ''}
                    onChange={(e) => setAnswers({ ...answers, modo: 'prova', dataProva: e.target.value })}
                    className={cx(inputCls, 'w-48')}
                  />
                </Field>
              )}
              {plan.range && (
                <div className="space-y-3">
                  <Field label={`semanas do ciclo (a regra aceita de ${plan.range.min} a ${plan.range.max}; padrão ${plan.range.default})`} hint="escolher aqui grava a duração do ciclo na anamnese; com data da prova, vale a data">
                    <Chips
                      value={raceDate ? -1 : (weeksN ?? -1)}
                      options={Array.from({ length: plan.range.max - plan.range.min + 1 }, (_, i) => plan.range!.min + i).map((n) => ({ value: n, label: `${n} sem` }))}
                      onToggle={(n) => {
                        setRaceDate('')
                        setAnswers({ ...answers, planDuration: String(n) })
                      }}
                    />
                  </Field>
                  <Field label="data da prova (opcional)" hint={`conta do início do ciclo (${typeof answers.startDate === 'string' && answers.startDate ? answers.startDate : 'hoje'}) até a prova, dentro da faixa`}>
                    <input type="date" aria-label="data da prova (opcional)" value={raceDate} onChange={(e) => setRaceDate(e.target.value)} className={cx(inputCls, 'w-48')} />
                  </Field>
                </div>
              )}
              {weeksN ? (
                <Field label={cycle ? 'semanas do ciclo (todas serão geradas)' : 'semana do ciclo'}>
                  <div className={cx(cycle && 'pointer-events-none opacity-60')}>
                    <Chips value={cycle ? allWeeks : semana} multi={cycle} options={allWeeks.map((n) => ({ value: n, label: `S${n}` }))} onToggle={setSemana} />
                  </div>
                </Field>
              ) : (
                plan.mode !== 'race' && (
                  <Field label="semana do ciclo" hint={`${plan.basis}; semana além do ciclo é recusada com o motivo`}>
                    <input type="number" min={1} aria-label="semana do ciclo" value={semana} onChange={(e) => setSemana(Math.max(1, Number(e.target.value) || 1))} className={cx(inputCls, 'w-24 font-mono')} />
                  </Field>
                )
              )}
              <label className="flex items-start gap-2 text-[15px]">
                <input type="checkbox" checked={cycle} onChange={(e) => setCycle(e.target.checked)} className="mt-1 accent-[var(--primary)]" />
                <span>
                  <b>ciclo completo (S1…S{weeksN ?? 'N'}, mesma seed)</b>
                  <span className="block text-[13px] text-muted-foreground">gera todas as semanas do mesmo aluno e abre a tela Ciclo: progressão, deload e validações do ciclo</span>
                </span>
              </label>
              <div className="text-[13px] text-muted-foreground">
                restrições do gerador: dias por semana {target?.constraints?.daysPerWeek?.join(' ou ') ?? '—'} · duração {target?.constraints?.durations ? `${target.constraints.durations.join(', ')} min` : '—'}
              </div>
              {cycle && (
                <div className="rounded-md border border-accent/30 bg-accent/10 px-3 py-2 text-[13px]">
                  <CostLine cost={cost} inline />
                </div>
              )}
            </div>
            <div className="grid items-start gap-6 sm:grid-cols-[180px_minmax(0,1fr)]">
              <Field label="seed (sorteio)">
                <div className="flex gap-1">
                  <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} className={cx(inputCls, 'font-mono')} />
                  <Btn onClick={() => setSeed(Math.floor(Math.random() * 99999))} title="seed aleatória">
                    🎲
                  </Btn>
                </div>
              </Field>
              {target?.addons ? (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-[15px]">
                    <input type="checkbox" checked={!!flags.includeWarmup} onChange={(e) => setFlags({ ...flags, includeWarmup: e.target.checked })} className="accent-[var(--primary)]" />
                    incluir aquecimento
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 text-[15px]">
                      <input type="checkbox" checked={!!flags.includeMobility} onChange={(e) => setFlags({ ...flags, includeMobility: e.target.checked })} className="accent-[var(--primary)]" />
                      incluir mobilidade
                    </label>
                    <div className={cx(!flags.includeMobility && 'pointer-events-none opacity-40')}>
                      <Chips value={flags.mobilityMinutes ?? 10} options={([5, 10, 15] as const).map((n) => ({ value: n, label: `${n} min` }))} onToggle={(v) => setFlags({ ...flags, mobilityMinutes: v })} />
                    </div>
                  </div>
                </div>
              ) : (
                <span className="text-[13px] text-muted-foreground">Este gerador não tem aquecimento/mobilidade opcionais.</span>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Cenários prontos" actions={<Link to={`/products/${productId}?tab=testar`} className="text-[13px] text-primary">ver resultados →</Link>}>
            <div className="flex flex-col gap-1.5">
              {prod.scenarios.map((s) => (
                <div key={s.id} className="flex items-center gap-2">
                  {mode !== 'single' && <input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked(toggle(picked, s.id))} className="accent-[var(--primary)]" />}
                  <button
                    type="button"
                    onClick={() => applyScenario(s)}
                    className={cx('flex-1 rounded-md border px-3 py-2 text-left text-[15px]', scenarioId === s.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40')}
                  >
                    {s.label}
                  </button>
                </div>
              ))}
              {presets?.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyScenario({ id: p.id, answers: p.answers as AnamneseAnswers, flags: p.flags })}
                  className={cx('rounded-md border border-dashed px-3 py-2 text-left text-[15px]', scenarioId === p.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40')}
                >
                  {p.label} <span className="text-xs text-muted-foreground">{p.source === 'spec' ? 'spec' : 'salvo'}</span>
                </button>
              ))}
              <Btn
                size="sm"
                variant="ghost"
                className="mt-1 self-start"
                onClick={async () => {
                  const label = window.prompt('Nome do cenário')?.trim()
                  if (!label) return
                  await savePreset({ product: productId, label, answers, flags })
                  reloadPresets()
                }}
              >
                + salvar respostas atuais como cenário
              </Btn>
            </div>
          </Card>
          <Card
            title="Gerar"
            actions={
              <Tabs<Mode>
                value={mode}
                onChange={setMode}
                items={[
                  { value: 'single', label: 'um' },
                  { value: 'batch', label: 'vários' },
                  { value: 'compare', label: 'no ar × trabalho' },
                ]}
              />
            }
          >
            <p className="mb-2 text-[13px] text-muted-foreground">
              {mode === 'single' && 'Gera um treino com as respostas acima.'}
              {mode === 'batch' && `Gera os ${picked.length} cenários marcados na versão escolhida.`}
              {mode === 'compare' && `Gera os ${picked.length} cenários no ar e na versão escolhida, e diz o que melhorou ou piorou.`}
            </p>
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">ver pedido técnico</summary>
              <pre className="mt-1 max-h-48 overflow-auto rounded-md bg-background p-2 font-mono leading-snug text-muted-foreground">{JSON.stringify(request, null, 1)}</pre>
            </details>
            <GuardBtn
              cap={target?.kind === 'mastra' ? 'lab:mastra' : 'lab:script'}
              variant="primary"
              className="mt-3 w-full"
              disabled={!request || busy || total === 0 || !!blocked || (mode === 'compare' && sourceKey === 'main')}
              onClick={async () => {
                if (!request) return
                setBusy(true)
                setError(null)
                try {
                  const res = await generate(request)
                  if (res.cycleId && !res.compareId) return navigate(`/cycles/${res.cycleId}`)
                  if (mode === 'single') return navigate(`/runs/${res.runIds[0]}`)
                  if (res.compareId) setCompareId(res.compareId)
                  else navigate(`/products/${productId}?tab=testar`)
                  reloadHist()
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e))
                  reloadHist()
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'gerando…' : cycle && mode === 'single' ? `gerar ciclo (${weeksN ?? 'N'} semanas)` : total > 1 ? `gerar ${total} treinos` : 'gerar treino'}
            </GuardBtn>
            <CostLine cost={cost} />
            {blocked && <p className="mt-1 text-[13px] text-warn">{blocked}</p>}
            {mode === 'compare' && sourceKey === 'main' && <p className="mt-1 text-[13px] text-warn">escolha a versão de um trabalho para comparar com o que está no ar</p>}
            {target?.kind === 'mastra' && mastra && !mastra.ok && (
              <div className="mt-2 rounded-md border border-bad/40 bg-bad/5 p-2 text-[13px] text-bad">
                <div className="font-semibold">Mastra local indisponível — falta:</div>
                <ul className="ml-4 list-disc">
                  {mastra.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {error && <p className="mt-2 whitespace-pre-wrap rounded-md border border-bad/40 bg-bad/5 p-2 text-[13px] text-bad">✕ {error}</p>}
          </Card>
        </div>
      </div>

      {compareId && <CompareCard id={compareId} product={productId} onDone={reloadHist} />}

      <Card title="Histórico" pad={false} className="mt-5">
        {!hist ? (
          <Loading />
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[15px]">
            <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">run</th>
                <th className="px-2 py-2 font-medium">gerador</th>
                <th className="px-2 py-2 font-medium">versão</th>
                <th className="px-2 py-2 font-medium">respostas</th>
                <th className="px-2 py-2 font-medium">resultado</th>
                <th className="px-2 py-2 text-right font-medium">duração / custo</th>
                <th className="px-4 py-2 text-right font-medium">quando</th>
              </tr>
            </thead>
            <tbody>
              {hist.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className="px-4 py-2.5 font-mono text-[13px]">
                    <Link to={`/runs/${r.id}`} className="text-primary hover:underline">
                      {r.id}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5 text-[13px]">
                    <Badge tone={r.target.kind === 'mastra' ? 'accent' : 'info'}>{r.target.kind}</Badge> <span className="font-mono">{r.target.id}</span>
                  </td>
                  <td className="px-2 py-2.5 text-[13px]">{r.source.kind === 'main' ? <Badge tone="ok">no ar</Badge> : <Badge tone="warn">{r.source.workId}</Badge>}</td>
                  <td className="px-2 py-2.5 text-[13px] text-muted-foreground">
                    {String(r.input.anamnese.skillLevel ?? '—')} · {r.input.anamnese.weeklyDays ? `${String(r.input.anamnese.weeklyDays)}x` : '—'} · S{r.input.semana} · seed {r.seed}
                    {r.input.includeWarmup && ' · +aquecimento'}
                    {r.input.includeMobility && ` · +mob ${r.input.mobilityMinutes}`}
                  </td>
                  <td className="max-w-[320px] px-2 py-2.5 text-[13px]">
                    {r.status === 'failed' ? (
                      <span className="text-bad">✕ {r.title}</span>
                    ) : (
                      <span>
                        <span className={cx('mr-2 font-mono', (r.passRate ?? 0) < 1 ? 'text-warn' : 'text-ok')}>{r.passRate != null ? pct(r.passRate) : '—'}</span>
                        <span className="text-muted-foreground">{r.title}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[13px] text-muted-foreground">
                    {ms(r.durationMs)} · {usd(r.costUsd)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-[13px] text-muted-foreground">{ago(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </Card>
    </>
  )
}

/** Custo antes de confirmar (script 0, Mastra pela faixa do histórico, ou "sem histórico"). */
function CostLine({ cost, inline }: { cost: { text: string; runs?: string }; inline?: boolean }) {
  return (
    <p className={cx('text-[13px]', inline ? '' : 'mt-1 text-muted-foreground')}>
      💲 {cost.text}
      {cost.runs && <span className="text-muted-foreground"> · {cost.runs}</span>}
    </p>
  )
}

/** Perguntas de dias por semana e de duração em minutos: só as opções que a regra do gerador aceita. */
const DAYS_KEYS = ['weeklyDays', 'frequencia']
const MINUTES_KEYS = ['tempoSessao']

function QuestionInput({ q, value, onChange, limits }: { q: Question; value?: string | string[]; onChange: (v: string | string[]) => void; limits?: TargetOption['constraints'] }) {
  const allowed = DAYS_KEYS.includes(q.key) ? limits?.daysPerWeek : MINUTES_KEYS.includes(q.key) ? limits?.durations : undefined
  const options = allowed ? q.options.filter((o) => allowed.includes(Number(o.value))) : q.options
  q = options === q.options ? q : { ...q, options }
  return (
    <Field label={q.title} hint={allowed ? `a regra do gerador aceita: ${allowed.join(', ')}` : undefined}>
      {q.kind === 'date' ? (
        <input type="date" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} className={cx(inputCls, 'w-48')} />
      ) : q.kind === 'multi' ? (
        <Chips multi value={Array.isArray(value) ? value : []} options={q.options.map((o) => ({ value: o.value, label: o.label }))} onToggle={(v) => onChange(toggle(Array.isArray(value) ? value : [], v))} />
      ) : (
        <Chips value={typeof value === 'string' ? value : ''} options={q.options.map((o) => ({ value: o.value, label: o.label }))} onToggle={onChange} />
      )}
    </Field>
  )
}

const VERDICT: Record<Verdict, { tone: Tone; label: string }> = {
  melhorou: { tone: 'ok', label: '▲ melhorou' },
  piorou: { tone: 'bad', label: '▼ piorou' },
  igual: { tone: 'muted', label: '= igual' },
  diferente: { tone: 'info', label: '≠ mudou (sem nota)' },
  pendente: { tone: 'warn', label: '… gerando' },
  falhou: { tone: 'bad', label: '✕ falhou' },
}

/** Resultado do no ar × trabalho por cenário; atualiza enquanto houver run gerando. */
function CompareCard({ id, product, onDone }: { id: string; product: ProductId; onDone: () => void }) {
  const [view, setView] = useState<CompareView | null>(null)
  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const v = await getCompare(id).catch(() => null)
      if (stop) return
      if (v) setView(v)
      if (!v || v.counts.pendente > 0) timer = setTimeout(tick, 2000)
      else onDone()
    }
    void tick()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [id])
  if (!view) return <Loading />
  return (
    <Card
      pad={false}
      className="mt-5"
      title={`No ar × trabalho ${view.workId}`}
      actions={
        <span className="flex gap-1.5 text-[13px]">
          <Badge tone="ok">{view.counts.melhorou} melhorou</Badge>
          <Badge tone="bad">{view.counts.piorou} piorou</Badge>
          <Badge>{view.counts.igual} igual</Badge>
          {view.counts.pendente > 0 && <Badge tone="warn">{view.counts.pendente} gerando</Badge>}
          <Link to={`/products/${product}?tab=testar`} className="ml-2 text-primary">
            ver no produto →
          </Link>
        </span>
      }
    >
      <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[15px]">
        <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-4 py-2 font-medium">cenário</th>
            <th className="px-2 py-2 text-right font-medium">no ar</th>
            <th className="px-2 py-2 text-right font-medium">{view.workId}</th>
            <th className="px-2 py-2 font-medium">resultado</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {view.rows.map((r) => (
            <tr key={`${r.scenario.id}-${r.semana}`} className={cx('border-b border-border/60 last:border-0', r.verdict === 'piorou' && 'bg-bad/5')}>
              <td className="px-4 py-2.5">
                {r.scenario.label} <span className="text-[13px] text-muted-foreground">· S{r.semana}</span>
              </td>
              <td className="px-2 py-2.5 text-right font-mono text-[13px]">
                <Link to={`/runs/${r.main.runId}`} className="hover:text-primary">
                  {r.main.score != null ? pct(r.main.score) : r.main.status}
                </Link>
              </td>
              <td className="px-2 py-2.5 text-right font-mono text-[13px]">
                <Link to={`/runs/${r.work.runId}`} className="hover:text-primary">
                  {r.work.score != null ? pct(r.work.score) : r.work.status}
                </Link>
              </td>
              <td className="px-2 py-2.5">
                <Badge tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Badge>
              </td>
              <td className="px-4 py-2.5 text-right">
                {(r.verdict === 'piorou' || r.verdict === 'falhou') && (
                  <AskBtn size="sm" variant="danger" denied="hide" ctx={{ product, workId: view.workId, about: r.scenario.label, draft: `O cenário “${r.scenario.label}” (S${r.semana}) ${r.verdict} no ${view.workId}: no ar ${r.main.runId}, trabalho ${r.work.runId}. Investigar e corrigir.` }}>
                    pedir correção
                  </AskBtn>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Card>
  )
}
