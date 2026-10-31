// Produto → aba "Regras": por gerador, as regras (tiers, exercícios curados, splits,
// periodização, lesões; na corrida, métodos e templates) e, em cada linha, os selos de
// onde a regra está copiada e se bate.
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, Chips, Empty, inputCls, Loading, SealLegend, Tabs } from '~/components/ui'
import { cx } from '~/lib/format'
import type { ProductId } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getRules } from './api'
import { countDiff, DiffNotes, hasDiff, rowTone, SealCells, SealHead, SealRow } from './seals'
import { LIMITANTES, REGIONS, type ExerciseType, type GeneratorRules, type InjuryRegion, type InjuryStatus, type PeriodWeek, type RuleExercise, type Tier } from './types'

const tierTone = { S: 'accent', A: 'info', B: 'muted' } as const
const selectCls = 'h-8 rounded-md border border-input bg-background px-2 text-[13px] text-foreground outline-none focus:border-ring'
export const injIcon: Record<InjuryStatus, string> = { livre: '✅', adaptar: '⚠', bloqueado: '🚫' }

export function TierBadge({ tier }: { tier: Tier }) {
  return <Badge tone={tierTone[tier]}>{tier}</Badge>
}

export function RulesView({ product }: { product: ProductId }) {
  const [params, setParams] = useSearchParams()
  const gen = params.get('gen') ?? undefined
  const { data } = useApi(() => getRules(product, gen), [product, gen])
  const [onlyDiff, setOnlyDiff] = useState(params.get('diff') === '1')
  if (!data) return <Loading />
  const r = data.rules
  const set = (k: string, v: string) => setParams((p) => (p.set(k, v), p))
  const diffs = countDiff(r.tiers) + countDiff(r.exercises) + countDiff(r.splits) + countDiff(r.periodization) + countDiff(r.injuries ?? []) + countDiff(r.methods ?? []) + countDiff(r.templates ?? [])
  const sections = [
    r.tiers.length && ['tiers', 'Tiers'],
    r.exercises.length && ['exercicios', `Exercícios (${r.exercises.length})`],
    r.splits.length && ['splits', 'Splits'],
    ['periodizacao', 'Periodização'],
    r.injuries && ['lesoes', 'Lesões'],
    r.methods && ['metodos', 'Métodos'],
    r.templates && ['templates', 'Templates'],
  ].filter(Boolean) as [string, string][]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="text-[13px] text-muted-foreground">gerador</div>
          <Chips value={r.id} options={data.generators.map((g) => ({ value: g.id, label: g.label }))} onToggle={(v) => set('gen', v)} />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
          <Badge>{r.weeks === 'race' ? 'semanas conforme a data da prova' : `${r.weeks} semanas`}</Badge>
          <Badge tone={diffs ? 'bad' : 'ok'}>{diffs ? `${diffs} regra(s) com cópia divergente` : 'todas as cópias batem'}</Badge>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="accent-[var(--primary)]" />
            só divergências
          </label>
          {product !== 'running' && (
            <Link to={`/products/${product}/rules/edit?gen=${r.id}`}>
              <Btn size="sm" variant="primary">
                ✎ mudar regras
              </Btn>
            </Link>
          )}
        </div>
      </div>

      <nav className="flex flex-wrap gap-1.5 text-[13px]">
        {sections.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-md border border-border px-2 py-1 text-muted-foreground hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>

      {r.tiers.length > 0 && <TiersSection r={r} onlyDiff={onlyDiff} />}
      {r.exercises.length > 0 && <ExercisesSection r={r} onlyDiff={onlyDiff} />}
      {r.splits.length > 0 && <SplitsSection r={r} onlyDiff={onlyDiff} />}
      <PeriodSection r={r} onlyDiff={onlyDiff} />
      {r.injuries && <InjuriesSection r={r} onlyDiff={onlyDiff} />}
      {r.methods && <MethodsSection r={r} onlyDiff={onlyDiff} />}
      {r.templates && <TemplatesSection r={r} onlyDiff={onlyDiff} />}
      <SealLegend />
    </div>
  )
}

function Section({ id, title, count, children, actions }: { id: string; title: ReactNode; count?: number; children: ReactNode; actions?: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      <Card
        pad={false}
        title={
          <span className="flex items-center gap-2">
            {title}
            {count != null && count > 0 && <Badge tone="bad">{count} divergente(s)</Badge>}
          </span>
        }
        actions={actions}
      >
        {children}
      </Card>
    </div>
  )
}

const th = 'px-2 py-2 font-medium'
const headRow = 'border-b border-border text-left text-[13px] uppercase tracking-wider text-muted-foreground'

function useAskRule(product: ProductId, gen: string) {
  const ask = useAsk()
  return (about: string) => ask({ product, about: `${gen}: ${about}`, draft: `No gerador ${gen}, sobre “${about}”, quero…` })
}

// --- Tiers ---------------------------------------------------------------------

function TiersSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const rows = onlyDiff ? r.tiers.filter((t) => hasDiff(t.seals)) : r.tiers
  return (
    <Section id="tiers" title="Tiers" count={countDiff(r.tiers)}>
      {!rows.length ? (
        <div className="p-4 text-[13px] text-muted-foreground">nenhuma divergência</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[15px]">
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'pl-4')}>tier</th>
                <th className={th}>reps</th>
                <th className={th}>descanso</th>
                <th className={th}>cadência</th>
                <SealHead sources={r.sources} />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.tier} className={cx('border-b border-border/50 align-top last:border-0', rowTone(t.seals))}>
                  <td className="py-2.5 pr-2 pl-4">
                    <div className="flex items-center gap-2 font-medium">
                      <TierBadge tier={t.tier} /> {t.label.split(' · ')[1]}
                    </div>
                    <div className="text-[13px] text-muted-foreground">{t.role}</div>
                    <DiffNotes seals={t.seals} />
                  </td>
                  <td className="px-2 py-2.5 font-mono text-[13px]">{t.reps}</td>
                  <td className="px-2 py-2.5 text-[13px]">{t.rest}</td>
                  <td className="px-2 py-2.5 font-mono text-[13px]">{t.cadence}</td>
                  <SealCells sources={r.sources} seals={t.seals} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Exercícios ----------------------------------------------------------------

type InjFilter = '' | `${InjuryRegion}:${InjuryStatus}`

function ExercisesSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const [q, setQ] = useState('')
  const [tiers, setTiers] = useState<Tier[]>([])
  const [group, setGroup] = useState('')
  const [types, setTypes] = useState<ExerciseType[]>([])
  const [inj, setInj] = useState<InjFilter>('')
  const askRule = useAskRule(r.product, r.id)
  const groups = useMemo(() => [...new Set(r.exercises.map((e) => e.group))], [r])
  const lesao = r.exercises.some((e) => e.injuries)
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])

  const rows = r.exercises.filter((e) => {
    if (onlyDiff && !hasDiff(e.seals)) return false
    if (q && !e.name.toLowerCase().includes(q.toLowerCase())) return false
    if (tiers.length && !tiers.includes(e.tier)) return false
    if (group && e.group !== group) return false
    if (types.length && !types.includes(e.type)) return false
    if (inj) {
      const [reg, st] = inj.split(':') as [InjuryRegion, InjuryStatus]
      if ((e.injuries?.[reg]?.status ?? 'livre') !== st) return false
    }
    return true
  })
  const byGroup = groups.map((g) => [g, rows.filter((e) => e.group === g)] as const).filter(([, xs]) => xs.length)

  return (
    <Section id="exercicios" title="Exercícios curados" count={countDiff(r.exercises)}>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="buscar exercício…" className={cx(inputCls, 'w-full sm:w-56')} />
        <Chips multi value={tiers} options={(['S', 'A', 'B'] as Tier[]).map((t) => ({ value: t, label: `tier ${t}` }))} onToggle={(t) => setTiers(toggle(tiers, t))} />
        <Chips multi value={types} options={(['FIXO', 'LIVRE', 'BW', 'ISO'] as ExerciseType[]).map((t) => ({ value: t, label: t }))} onToggle={(t) => setTypes(toggle(types, t))} />
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={selectCls} aria-label="grupo">
          <option value="">todos os grupos</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        {lesao && (
          <select value={inj} onChange={(e) => setInj(e.target.value as InjFilter)} className={selectCls} aria-label="lesão">
            <option value="">qualquer lesão</option>
            {REGIONS.flatMap((reg) =>
              (['adaptar', 'bloqueado'] as InjuryStatus[]).map((st) => (
                <option key={`${reg.id}:${st}`} value={`${reg.id}:${st}`}>
                  {reg.icon} {reg.label} · {injIcon[st]} {st}
                </option>
              )),
            )}
          </select>
        )}
        <span className="ml-auto text-[13px] text-muted-foreground">
          {rows.length} de {r.exercises.length}
        </span>
      </div>

      {!rows.length && <div className="p-4"><Empty>nenhum exercício com esses filtros</Empty></div>}

      {/* desktop */}
      {rows.length > 0 && (
        <table className="hidden w-full text-[15px] md:table">
          <thead>
            <tr className={headRow}>
              <th className={cx(th, 'pl-4')}>exercício</th>
              <th className={cx(th, 'w-12')}>tier</th>
              <th className={cx(th, 'w-16')}>tipo</th>
              <th className={cx(th, 'w-12')}>fator</th>
              {lesao && REGIONS.map((reg) => <th key={reg.id} title={reg.label} className="w-9 px-0.5 py-2 text-center font-medium">{reg.icon}</th>)}
              <SealHead sources={r.sources} />
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {byGroup.map(([g, xs]) => (
              <Fragment key={g}>
                <tr className="bg-background/60">
                  <td colSpan={20} className="px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {g} · {xs.length}
                  </td>
                </tr>
                {xs.map((e) => (
                  <ExerciseRow key={e.name} e={e} r={r} lesao={lesao} onAsk={() => askRule(e.name)} />
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}

      {/* celular */}
      <div className="divide-y divide-border/60 md:hidden">
        {byGroup.map(([g, xs]) => (
          <Fragment key={g}>
            <div className="bg-background/60 px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">
              {g} · {xs.length}
            </div>
            {xs.map((e) => (
              <div key={e.name} className={cx('px-4 py-3', rowTone(e.seals))}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{e.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                      <TierBadge tier={e.tier} /> {e.type} · F{e.factor} · {e.complexity}
                    </div>
                  </div>
                </div>
                {e.injuries && <InjuryLine e={e} />}
                <SealRow sources={r.sources} seals={e.seals} className="mt-2" />
                <DiffNotes seals={e.seals} />
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </Section>
  )
}

function InjuryLine({ e }: { e: RuleExercise }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
      {REGIONS.map((reg) => {
        const c = e.injuries?.[reg.id]
        if (!c || c.status === 'livre') return null
        return (
          <span key={reg.id} className={c.status === 'bloqueado' ? 'text-bad' : 'text-warn'}>
            {reg.icon} {injIcon[c.status]} {c.note}
          </span>
        )
      })}
    </div>
  )
}

function ExerciseRow({ e, r, lesao, onAsk }: { e: RuleExercise; r: GeneratorRules; lesao: boolean; onAsk: () => void }) {
  return (
    <tr className={cx('group border-b border-border/50 align-top last:border-0 hover:bg-muted/30', rowTone(e.seals))}>
      <td className="py-2 pr-2 pl-4">
        <div className="font-medium">{e.name}</div>
        {(e.pattern || e.obs) && <div className="text-[13px] text-muted-foreground">{[e.pattern, e.obs].filter(Boolean).join(' · ')}</div>}
        <DiffNotes seals={e.seals} />
      </td>
      <td className="px-2 py-2">
        <TierBadge tier={e.tier} />
      </td>
      <td className="px-2 py-2 text-[13px]">{e.type}</td>
      <td className="px-2 py-2 font-mono text-[13px] text-muted-foreground">F{e.factor}</td>
      {lesao &&
        REGIONS.map((reg) => {
          const c = e.injuries?.[reg.id]
          return (
            <td key={reg.id} title={c ? `${reg.label}: ${c.status}${c.note ? ` · ${c.note}` : ''}` : reg.label} className="px-0.5 py-2 text-center text-[13px]">
              {c ? injIcon[c.status] : '·'}
            </td>
          )
        })}
      <SealCells sources={r.sources} seals={e.seals} />
      <td className="px-1 py-2 text-right">
        <Btn size="sm" variant="ghost" className="opacity-0 group-hover:opacity-100" title="pedir ajuste neste exercício" onClick={onAsk}>
          💬
        </Btn>
      </td>
    </tr>
  )
}

// --- Splits --------------------------------------------------------------------

function SplitsSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const freqs = [...new Set(r.splits.map((s) => s.freq))]
  const [freq, setFreq] = useState(freqs.includes(3) ? 3 : freqs[0])
  const [open, setOpen] = useState<string | null>(null)
  const rows = r.splits.filter((s) => s.freq === freq && (!onlyDiff || hasDiff(s.seals)))
  return (
    <Section
      id="splits"
      title="Splits por frequência"
      count={countDiff(r.splits)}
      actions={<Tabs<string> value={String(freq)} onChange={(v) => setFreq(Number(v))} items={freqs.map((f) => ({ value: String(f), label: `${f}×/sem${countDiff(r.splits.filter((s) => s.freq === f)) ? ' ✕' : ''}` }))} />}
    >
      {!rows.length && <div className="p-4 text-[13px] text-muted-foreground">nenhuma divergência em {freq}×</div>}
      <div className="divide-y divide-border/60">
        {rows.map((v) => (
          <div key={v.id} className={cx(rowTone(v.seals))}>
            <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-left hover:bg-muted/30">
              <span className="font-mono text-[13px] text-muted-foreground">V{v.n}</span>
              <span className="min-w-0 flex-1 font-medium">{v.name}</span>
              <span className="text-[13px] text-muted-foreground">
                {v.days.length} dias · {v.minutes}
              </span>
              {v.unknown.length > 0 && <Badge tone="warn" className="hidden sm:inline-flex">{v.unknown.length} nomes fora da tier-list</Badge>}
              <SealRow sources={r.sources} seals={v.seals} />
              <span className="text-muted-foreground">{open === v.id ? '▾' : '▸'}</span>
            </button>
            {open === v.id && (
              <div className="px-4 pb-3">
                <DiffNotes seals={v.seals} />
                <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {v.days.map((d) => (
                    <div key={d.label} className="rounded-md border border-border p-2.5">
                      <div className="mb-1 text-[13px] font-semibold">{d.label}</div>
                      <ol className="space-y-0.5 text-[13px]">
                        {d.exercises.map((x, i) => (
                          <li key={`${x}-${i}`} className={cx(v.unknown.includes(x) ? 'text-warn' : 'text-foreground/90')} title={v.unknown.includes(x) ? 'nome não está na tier-list (o script resolve por sinônimo)' : undefined}>
                            {i + 1}. {x}
                            {v.unknown.includes(x) && ' ⚠'}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
                {v.unknown.length > 0 && <p className="mt-2 text-[13px] text-warn">⚠ {v.unknown.join(', ')} — escritos diferente da tier-list.</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </Section>
  )
}

// --- Periodização --------------------------------------------------------------

const TIERS: Tier[] = ['S', 'A', 'B']

export function periodCellDiff(w: PeriodWeek, field: 'rir' | 'reps' | 'sets', tier: Tier) {
  return w.cellDiffs?.find((c) => c.cell === `${field}.${tier}`)
}

function PeriodSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const running = r.product === 'running'
  const rows = onlyDiff ? r.periodization.filter((w) => hasDiff(w.seals)) : r.periodization
  return (
    <Section id="periodizacao" title={running ? 'Progressão de volume (modo contínuo)' : `Periodização · ${r.periodization.length} semanas`} count={countDiff(r.periodization)}>
      {running && <p className="border-b border-border px-4 py-2 text-[13px] text-muted-foreground">No modo prova, as semanas contam para trás a partir da data da prova (periodização regressiva). Aqui, as primeiras 8 do modo contínuo.</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-[15px]">
          <thead>
            <tr className={headRow}>
              <th className={cx(th, 'pl-4')}>semana</th>
              {!running && (
                <>
                  <th className={cx(th, 'border-l border-border text-center')} colSpan={3}>RIR · S / A / B</th>
                  <th className={cx(th, 'border-l border-border text-center')} colSpan={3}>reps · S / A / B</th>
                  <th className={cx(th, 'border-l border-border text-center')} colSpan={3}>séries · S / A / B</th>
                </>
              )}
              {running && <th className={th}>volume e intensidade</th>}
              <SealHead sources={r.sources} className="border-l border-border first:border-l" />
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.week} className={cx('border-b border-border/50 align-top last:border-0', w.deload && 'bg-info/10', !w.deload && rowTone(w.seals))}>
                <td className="py-2 pr-2 pl-4">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-[17px] font-bold">S{w.week}</span>
                    <span className="font-medium">{w.phase}</span>
                    {w.deload && <Badge tone="info">deload</Badge>}
                  </div>
                  {!running && <div className="text-[13px] text-muted-foreground">{w.volume}</div>}
                  <DiffNotes seals={w.seals} />
                </td>
                {!running &&
                  (['rir', 'reps', 'sets'] as const).flatMap((f) =>
                    TIERS.map((t, i) => {
                      const d = periodCellDiff(w, f, t)
                      return (
                        <td key={`${f}${t}`} title={d?.text} className={cx('px-1.5 py-2 text-center font-mono text-[13px]', i === 0 && 'border-l border-border', d && 'text-bad')}>
                          <span className={cx(d && 'rounded border border-bad/40 bg-bad/15 px-1')}>{w[f][t]}</span>
                        </td>
                      )
                    }),
                  )}
                {running && <td className="px-2 py-2 text-[13px]">{w.volume}</td>}
                <SealCells sources={r.sources} seals={w.seals} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

// --- Lesões --------------------------------------------------------------------

function InjuriesSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const all = r.injuries ?? []
  const rows = onlyDiff ? all.filter((x) => hasDiff(x.seals)) : all
  const blocked = r.exercises.filter((e) => Object.values(e.injuries ?? {}).some((c) => c?.status === 'bloqueado'))
  return (
    <Section id="lesoes" title="Lesões · regras por região" count={countDiff(all)}>
      <div className="grid gap-px bg-border md:grid-cols-2">
        {REGIONS.map((reg) => {
          const xs = rows.filter((x) => x.region === reg.id)
          const nBlocked = blocked.filter((e) => e.injuries?.[reg.id]?.status === 'bloqueado').length
          const nAdapt = r.exercises.filter((e) => e.injuries?.[reg.id]?.status === 'adaptar').length
          return (
            <div key={reg.id} className="bg-card p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-lg">{reg.icon}</span>
                <span className="font-semibold">{reg.label}</span>
                <Badge tone="bad">🚫 {nBlocked} bloqueados</Badge>
                <Badge tone="warn">⚠ {nAdapt} adaptar</Badge>
              </div>
              {!xs.length && <div className="text-[13px] text-muted-foreground">nenhuma divergência</div>}
              <ul className="space-y-2.5">
                {xs.map((x) => (
                  <li key={x.category + x.text} className="text-[15px]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="mr-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">{x.category}</span>
                        {x.text}
                      </div>
                      <SealRow sources={r.sources} seals={x.seals} />
                    </div>
                    <DiffNotes seals={x.seals} />
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

// --- Corrida: métodos e templates ----------------------------------------------

const prioTone = { P1: 'ok', P2: 'info', P3: 'muted', '—': 'muted' } as const

function MethodsSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const all = r.methods ?? []
  const rows = onlyDiff ? all.filter((m) => hasDiff(m.seals)) : all
  return (
    <Section id="metodos" title={`Métodos · ${all.length}`} count={countDiff(all)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-[15px]">
          <thead>
            <tr className={headRow}>
              <th className={cx(th, 'pl-4')}>método</th>
              <th className={th}>zona</th>
              {LIMITANTES.map((l) => (
                <th key={l.id} className={cx(th, 'text-center')}>
                  {l.label}
                </th>
              ))}
              <SealHead sources={r.sources} />
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.name} className={cx('border-b border-border/50 align-top last:border-0', rowTone(m.seals))}>
                <td className="py-2 pr-2 pl-4">
                  <div className="font-medium">{m.name}</div>
                  <div className="text-[13px] text-muted-foreground">{m.format}</div>
                  <DiffNotes seals={m.seals} />
                </td>
                <td className="px-2 py-2 text-[13px]">{m.zone}</td>
                {LIMITANTES.map((l) => (
                  <td key={l.id} className="px-2 py-2 text-center">
                    {m.priority[l.id] === '—' ? <span className="text-muted-foreground/40">—</span> : <Badge tone={prioTone[m.priority[l.id]]}>{m.priority[l.id]}</Badge>}
                  </td>
                ))}
                <SealCells sources={r.sources} seals={m.seals} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">P1 = essencial · P2 = importante · P3 = complemento, por limitante do atleta.</p>
    </Section>
  )
}

function TemplatesSection({ r, onlyDiff }: { r: GeneratorRules; onlyDiff: boolean }) {
  const all = r.templates ?? []
  const objetivos = [...new Set(all.map((x) => x.objetivo))]
  return (
    <Section id="templates" title="Templates · limitante × objetivo" count={countDiff(all)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] table-fixed text-[13px]">
          <thead>
            <tr className={headRow}>
              <th className={cx(th, 'w-32 pl-4')}>limitante</th>
              {objetivos.map((o) => (
                <th key={o} className={th}>
                  {o}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LIMITANTES.map((l) => (
              <tr key={l.id} className="border-b border-border/50 align-top last:border-0">
                <td className="py-2 pr-2 pl-4 font-medium">{l.label}</td>
                {objetivos.map((o) => {
                  const x = all.find((y) => y.limitante === l.id && y.objetivo === o)
                  if (!x) return <td key={o} />
                  const bad = hasDiff(x.seals)
                  return (
                    <td key={o} className="px-1.5 py-1.5">
                      <div className={cx('rounded-md border p-2', bad ? 'border-bad/40 bg-bad/10' : 'border-border', onlyDiff && !bad && 'opacity-30')}>
                        <div className="font-medium">{x.quality}</div>
                        <div className="text-muted-foreground">
                          {x.weeks} sem · {x.sessions}
                        </div>
                        <SealRow sources={r.sources} seals={x.seals} className="mt-1.5" />
                        <DiffNotes seals={x.seals} />
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}
