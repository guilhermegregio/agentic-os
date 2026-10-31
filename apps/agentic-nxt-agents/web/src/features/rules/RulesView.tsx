// Produto → aba "Regras": por gerador, as regras (tiers, exercícios curados, splits,
// periodização, restrições, lesões; na corrida, métodos e templates), o aviso da origem
// (fonte única ou script) e, em cada linha, os selos de onde a regra está copiada.
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { GuardBtn, useCan } from '~/components/access'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, Chips, Empty, inputCls, Loading, SealLegend, Tabs, type Tone } from '~/components/ui'
import { cx } from '~/lib/format'
import type { ProductId } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { alignRule, consolidateRules, getRules } from './api'
import { countDiff, DiffNotes, hasDiff, rowTone, SealCells, SealHead, SealRow } from './seals'
import type { GeneratorRules, InjuryStatus, PeriodWeek, RuleExercise, RunningMethod, Seals, Split, Tier } from './types'
import { weeksLabel } from './weeks'

const selectCls = 'h-8 rounded-md border border-input bg-background px-2 text-[13px] text-foreground outline-none focus:border-ring'
export const injIcon: Record<InjuryStatus, string> = { livre: '✅', adaptar: '⚠', bloqueado: '🚫' }
const REGION: Record<string, { label: string; icon: string }> = {
  joelho: { label: 'Joelho/Tornozelo', icon: '🦵' },
  ombro: { label: 'Ombro', icon: '💪' },
  cotovelo: { label: 'Cotovelo/Punho', icon: '🦾' },
  lombar: { label: 'Lombar/Coluna', icon: '🔵' },
  quadril: { label: 'Quadril/Coxa', icon: '🍑' },
}
const region = (id: string) => REGION[id] ?? { label: id.charAt(0).toUpperCase() + id.slice(1), icon: '•' }
const tierTone = (t: Tier): Tone => ({ S: 'accent', A: 'info', B: 'muted', P: 'warn' } as Record<string, Tone>)[t] ?? 'muted'
/** "core__core_anti_extensao" → "core · core anti extensao" (grupos do script de Força p/ Corredores). */
const prettyGroup = (g?: string) => (g ? g.replace(/__/g, ' · ').replace(/_/g, ' ') : '—')
const dash = (v: unknown) => (v == null || v === '' ? '—' : String(v))

export function TierBadge({ tier }: { tier: Tier }) {
  return <Badge tone={tierTone(tier)}>{tier}</Badge>
}

/**
 * Ação de escrita nas regras (mudar, consolidar, alinhar): trava por `regras:editar` (sem
 * ela, desabilitada com o motivo). Com `open`, abre o trabalho no servidor e vai para ele;
 * a recusa aparece embaixo do botão.
 */
function RuleAction({ children, onClick, open, compact, ...rest }: { children: ReactNode; onClick?: () => void; open?: () => Promise<{ workId: string }>; compact?: boolean; size?: 'sm' | 'md'; variant?: 'primary' | 'ghost' | 'outline' | 'danger'; className?: string }) {
  const can = useCan()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!can('regras:editar') || !can('trabalhos:criar'))
    return (
      <GuardBtn cap={can('regras:editar') ? 'trabalhos:criar' : 'regras:editar'} note={compact ? 'none' : 'below'} {...rest}>
        {children}
      </GuardBtn>
    )
  const run = async () => {
    if (!open) return onClick?.()
    setBusy(true)
    setError(null)
    try {
      navigate(`/works/${(await open()).workId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className={cx('inline-flex gap-1', compact ? 'flex-col items-start' : 'flex-col items-stretch md:items-end')}>
      <Btn {...rest} disabled={busy} onClick={() => void run()}>
        {busy ? 'abrindo…' : children}
      </Btn>
      {error && <span className="text-[12px] leading-snug text-bad">✕ {error}</span>}
    </span>
  )
}

function useAskRule(product: ProductId, gen: string) {
  const ask = useAsk()
  return (about: string) => ask({ product, about: `${gen}: ${about}`, draft: `No gerador ${gen}, sobre “${about}”, quero…` })
}

/** Botão por regra divergente: abre um trabalho `regras` para alinhar as cópias com a referência. */
function AlignBtn({ product, gen, about }: { product: ProductId; gen: string; about: string }) {
  return (
    <RuleAction compact size="sm" variant="ghost" className="mt-1 h-6 px-1.5 text-[12px]" open={() => alignRule(product, gen, about)}>
      abrir trabalho para alinhar
    </RuleAction>
  )
}

export function RulesView({ product }: { product: ProductId }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const gen = params.get('gen') ?? undefined
  const root = params.get('root') ?? undefined
  const { data, error } = useApi(() => getRules(product, gen, root), [product, gen, root])
  const [onlyDiff, setOnlyDiff] = useState(params.get('diff') === '1')
  if (error) return <Card title="Não deu para ler as regras"><div className="text-[15px] text-bad">{error}</div></Card>
  if (!data) return <Loading />
  const r = data.generator
  const set = (k: string, v: string) => setParams((p) => (p.set(k, v), p))
  const prefix = /^(.*?) — /.exec(r.label)?.[1]
  const short = (label: string) => (prefix && label.startsWith(`${prefix} — `) ? label.slice(prefix.length + 3) : label)
  const sections = [
    r.tiers.length && ['tiers', 'Tiers'],
    r.exercises.length && ['exercicios', `Exercícios (${r.exercises.length})`],
    r.splits.length && ['splits', 'Splits'],
    ['periodizacao', 'Periodização'],
    ['restricoes', 'Restrições'],
    r.injuryRules && ['lesoes', 'Lesões'],
    r.running && ['metodos', 'Métodos'],
    r.running && ['templates', 'Templates'],
  ].filter(Boolean) as [string, string][]

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="text-[13px] text-muted-foreground">gerador{prefix ? ` · ${prefix}` : ''}</div>
        <Chips value={r.id} options={data.generators.map((g) => ({ value: g.id, label: short(g.label) }))} onToggle={(v) => set('gen', v)} />
      </div>

      {r.origin === 'fonte-unica' ? (
        <div role="note" className="rounded-md border border-ok/30 bg-ok/10 px-3 py-2 text-[15px] text-ok">
          ✓ {r.notice}
        </div>
      ) : (
        <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/30 bg-warn/10 px-3 py-2">
          <span className="text-[15px] text-warn">⚠ {r.notice}</span>
          <RuleAction size="sm" open={() => consolidateRules(product, r.id)}>
            consolidar regras
          </RuleAction>
        </div>
      )}
      {r.sourceErrors && r.sourceErrors.length > 0 && (
        <div role="alert" className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[15px] text-bad">
          <div className="font-semibold">✕ a fonte única deste gerador tem erros</div>
          <ul className="ml-5 list-disc text-[13px]">
            {r.sourceErrors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
          <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">semanas: {weeksLabel(r.constraints.weeks)}</span>
          <Badge tone={r.divergent ? 'bad' : 'ok'}>{r.divergent ? `${r.divergent} regras com cópia divergente` : 'todas as cópias batem'}</Badge>
          {r.outsideCurated.length > 0 && <Badge tone="warn">{new Set(r.outsideCurated.map((x) => x.name)).size} nomes fora da lista curada</Badge>}
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="accent-[var(--primary)]" />
            só divergências
          </label>
        </div>
        {product !== 'running' && (
          <RuleAction size="sm" variant="primary" onClick={() => navigate(`/products/${product}/rules/edit?gen=${r.id}`)}>
            ✎ mudar regras
          </RuleAction>
        )}
      </div>

      <nav className="flex flex-wrap gap-1.5 text-[13px]">
        {sections.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-md border border-border px-2 py-1 text-muted-foreground hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>

      {r.tiers.length > 0 && <TiersSection product={product} r={r} onlyDiff={onlyDiff} />}
      {r.exercises.length > 0 && <ExercisesSection product={product} r={r} onlyDiff={onlyDiff} />}
      {r.splits.length > 0 && <SplitsSection product={product} r={r} onlyDiff={onlyDiff} />}
      <PeriodSection product={product} r={r} onlyDiff={onlyDiff} />
      <ConstraintsSection product={product} r={r} onlyDiff={onlyDiff} />
      {r.injuryRules && <InjuriesSection product={product} r={r} onlyDiff={onlyDiff} />}
      {r.running && <MethodsSection product={product} r={r} onlyDiff={onlyDiff} />}
      {r.running && <TemplatesSection product={product} r={r} onlyDiff={onlyDiff} />}
      <SealLegend />
    </div>
  )
}

type SectionProps = { product: ProductId; r: GeneratorRules; onlyDiff: boolean }

function Section({ id, title, count, children, actions }: { id: string; title: ReactNode; count?: number; children: ReactNode; actions?: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-4">
      <Card
        pad={false}
        title={
          <span className="flex flex-wrap items-center gap-2">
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

const NoDiff = () => <div className="p-4 text-[13px] text-muted-foreground">nenhuma divergência</div>
const th = 'px-2 py-2 font-medium'
const headRow = 'border-b border-border text-left text-[13px] uppercase tracking-wider text-muted-foreground'

/** Notas da cópia divergente + botão de alinhar (só quando há divergência). */
function DiffBlock({ product, r, seals, about }: { product: ProductId; r: GeneratorRules; seals: Seals; about: string }) {
  if (!hasDiff(seals)) return null
  return (
    <>
      <DiffNotes seals={seals} />
      <AlignBtn product={product} gen={r.id} about={about} />
    </>
  )
}

// --- Tiers ---------------------------------------------------------------------

function TiersSection({ product, r, onlyDiff }: SectionProps) {
  const rows = onlyDiff ? r.tiers.filter((t) => hasDiff(t.seals)) : r.tiers
  return (
    <Section id="tiers" title="Tiers" count={countDiff(r.tiers)}>
      {!rows.length ? (
        <NoDiff />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[15px]">
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'pl-4')}>tier</th>
                <th className={th}>reps</th>
                <th className={th}>descanso</th>
                <th className={th}>cadência</th>
                <SealHead copies={r.copies} />
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.tier} className={cx('border-b border-border/50 align-top last:border-0', rowTone(t.seals))}>
                  <td className="py-2.5 pr-2 pl-4">
                    <div className="flex items-center gap-2 font-medium">
                      <TierBadge tier={t.tier} /> {t.label ?? '—'}
                    </div>
                    {t.role && <div className="text-[13px] text-muted-foreground">{t.role}</div>}
                    <DiffBlock product={product} r={r} seals={t.seals} about={`tier ${t.tier}`} />
                  </td>
                  <td className="px-2 py-2.5 font-mono text-[13px]">{dash(t.reps)}</td>
                  <td className="px-2 py-2.5 text-[13px]">{dash(t.rest)}</td>
                  <td className="px-2 py-2.5 font-mono text-[13px]">{dash(t.cadence)}</td>
                  <SealCells copies={r.copies} seals={t.seals} />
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

const regionsOf = (r: GeneratorRules) => [...new Set([...r.exercises.flatMap((e) => Object.keys(e.injury ?? {})), ...(r.injuryRules ?? []).map((x) => x.region)])]

function ExercisesSection({ product, r, onlyDiff }: SectionProps) {
  const [q, setQ] = useState('')
  const [tiers, setTiers] = useState<Tier[]>([])
  const [group, setGroup] = useState('')
  const [types, setTypes] = useState<string[]>([])
  const [inj, setInj] = useState('')
  const askRule = useAskRule(product, r.id)
  const groups = useMemo(() => [...new Set(r.exercises.map((e) => e.group ?? ''))], [r])
  const allTiers = useMemo(() => [...new Set(r.exercises.map((e) => e.tier))].sort(), [r])
  const allTypes = useMemo(() => [...new Set(r.exercises.map((e) => e.type).filter((t): t is string => !!t))].sort(), [r])
  const regions = useMemo(() => (r.injuryRules ? regionsOf(r) : []), [r])
  const lesao = regions.length > 0
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])

  const rows = r.exercises.filter((e) => {
    if (onlyDiff && !hasDiff(e.seals)) return false
    if (q && !e.name.toLowerCase().includes(q.toLowerCase())) return false
    if (tiers.length && !tiers.includes(e.tier)) return false
    if (group && (e.group ?? '') !== group) return false
    if (types.length && !types.includes(e.type ?? '')) return false
    if (inj) {
      const [reg, st] = inj.split(':')
      if ((e.injury?.[reg]?.status ?? 'livre') !== st) return false
    }
    return true
  })
  const byGroup = groups.map((g) => [g, rows.filter((e) => (e.group ?? '') === g)] as const).filter(([, xs]) => xs.length)

  return (
    <Section id="exercicios" title="Exercícios curados" count={countDiff(r.exercises)}>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="buscar exercício…" aria-label="buscar exercício" className={cx(inputCls, 'w-full sm:w-56')} />
        {allTiers.length > 1 && <Chips multi value={tiers} options={allTiers.map((t) => ({ value: t, label: `tier ${t}` }))} onToggle={(t) => setTiers(toggle(tiers, t))} />}
        {allTypes.length > 1 && <Chips multi value={types} options={allTypes.map((t) => ({ value: t, label: t }))} onToggle={(t) => setTypes(toggle(types, t))} />}
        {groups.length > 1 && (
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={selectCls} aria-label="grupo">
            <option value="">todos os grupos</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {prettyGroup(g)}
              </option>
            ))}
          </select>
        )}
        {lesao && (
          <select value={inj} onChange={(e) => setInj(e.target.value)} className={selectCls} aria-label="lesão">
            <option value="">qualquer lesão</option>
            {regions.flatMap((reg) =>
              (['adaptar', 'bloqueado'] as InjuryStatus[]).map((st) => (
                <option key={`${reg}:${st}`} value={`${reg}:${st}`}>
                  {region(reg).icon} {region(reg).label} — {injIcon[st]} {st}
                </option>
              )),
            )}
          </select>
        )}
        <span className="ml-auto text-[13px] text-muted-foreground">
          {rows.length} de {r.exercises.length}
        </span>
      </div>

      {!rows.length && (onlyDiff && !q && !tiers.length && !group && !types.length && !inj ? <NoDiff /> : <div className="p-4"><Empty>nenhum exercício com esses filtros</Empty></div>)}

      {/* desktop */}
      {rows.length > 0 && (
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-[15px]">
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'pl-4')}>exercício</th>
                <th className={cx(th, 'w-12')}>tier</th>
                <th className={cx(th, 'w-16')}>tipo</th>
                <th className={cx(th, 'w-12')}>fator</th>
                {lesao &&
                  regions.map((reg) => (
                    <th key={reg} title={region(reg).label} className="w-9 px-0.5 py-2 text-center font-medium">
                      {region(reg).icon}
                    </th>
                  ))}
                <SealHead copies={r.copies} />
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {byGroup.map(([g, xs]) => (
                <Fragment key={g}>
                  <tr className="bg-background/60">
                    <td colSpan={20} className="px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {prettyGroup(g)} · {xs.length}
                    </td>
                  </tr>
                  {xs.map((e) => (
                    <ExerciseRow key={e.id} e={e} r={r} product={product} regions={regions} onAsk={() => askRule(e.name)} />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* celular */}
      <div className="divide-y divide-border/60 md:hidden">
        {byGroup.map(([g, xs]) => (
          <Fragment key={g}>
            <div className="bg-background/60 px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">
              {prettyGroup(g)} · {xs.length}
            </div>
            {xs.map((e) => (
              <div key={e.id} className={cx('px-4 py-3', rowTone(e.seals))}>
                <div className="font-medium">{e.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                  <TierBadge tier={e.tier} /> {dash(e.type)} · {e.factor != null ? `F${e.factor}` : '—'}
                  {e.complexity && ` · ${e.complexity}`}
                  <ExtraIn e={e} />
                </div>
                {e.injury && <InjuryLine e={e} />}
                <SealRow copies={r.copies} seals={e.seals} className="mt-2" />
                <DiffBlock product={product} r={r} seals={e.seals} about={e.name} />
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </Section>
  )
}

function ExtraIn({ e }: { e: { extraIn?: string[] } }) {
  if (!e.extraIn?.length) return null
  return <Badge tone="warn">só na {e.extraIn.join(', ')}</Badge>
}

function InjuryLine({ e }: { e: RuleExercise }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
      {Object.entries(e.injury ?? {}).map(([reg, c]) => {
        if (c.status === 'livre') return null
        return (
          <span key={reg} className={c.status === 'bloqueado' ? 'text-bad' : 'text-warn'}>
            {region(reg).icon} {injIcon[c.status]} {c.status}
            {c.note && ` — ${c.note}`}
          </span>
        )
      })}
    </div>
  )
}

function ExerciseRow({ e, r, product, regions, onAsk }: { e: RuleExercise; r: GeneratorRules; product: ProductId; regions: string[]; onAsk: () => void }) {
  return (
    <tr className={cx('group border-b border-border/50 align-top last:border-0 hover:bg-muted/30', rowTone(e.seals))}>
      <td className="py-2 pr-2 pl-4">
        <div className="flex flex-wrap items-center gap-1.5 font-medium">
          {e.name} <ExtraIn e={e} />
        </div>
        {(e.pattern || e.obs || e.complexity) && <div className="text-[13px] text-muted-foreground">{[e.complexity, e.pattern, e.obs].filter(Boolean).join(' · ')}</div>}
        <DiffBlock product={product} r={r} seals={e.seals} about={e.name} />
      </td>
      <td className="px-2 py-2">
        <TierBadge tier={e.tier} />
      </td>
      <td className="px-2 py-2 text-[13px]">{dash(e.type)}</td>
      <td className="px-2 py-2 font-mono text-[13px] text-muted-foreground">{e.factor != null ? `F${e.factor}` : '—'}</td>
      {regions.map((reg) => {
        const c = e.injury?.[reg]
        return (
          <td key={reg} title={c ? `${region(reg).label}: ${c.status}${c.note ? ` — ${c.note}` : ''}` : `${region(reg).label}: —`} className="px-0.5 py-2 text-center text-[13px]">
            {c ? injIcon[c.status] : <span className="text-muted-foreground/40">—</span>}
          </td>
        )
      })}
      <SealCells copies={r.copies} seals={e.seals} />
      <td className="px-1 py-2 text-right">
        <Btn size="sm" variant="ghost" className="opacity-0 group-hover:opacity-100 focus:opacity-100" title="pedir ajuste neste exercício" onClick={onAsk}>
          💬
        </Btn>
      </td>
    </tr>
  )
}

// --- Splits --------------------------------------------------------------------

/** Split divergente: alguma cópia ✕/— ou nome fora da lista curada (nunca sinônimo). */
const splitDiff = (s: Split) => hasDiff(s.seals) || s.outsideCurated.length > 0

function SplitsSection({ product, r, onlyDiff }: SectionProps) {
  const freqs = [...new Set(r.splits.map((s) => s.freq))].sort((a, b) => a - b)
  const [freq, setFreq] = useState(freqs.includes(3) ? 3 : freqs[0])
  const [open, setOpen] = useState<string | null>(null)
  const rows = r.splits.filter((s) => s.freq === freq && (!onlyDiff || splitDiff(s)))
  return (
    <Section
      id="splits"
      title="Splits por frequência"
      count={r.splits.filter(splitDiff).length}
      actions={<Tabs<string> value={String(freq)} onChange={(v) => setFreq(Number(v))} items={freqs.map((f) => ({ value: String(f), label: `${f}×/sem${r.splits.some((s) => s.freq === f && splitDiff(s)) ? ' ✕' : ''}` }))} />}
    >
      {!rows.length && <NoDiff />}
      <div className="divide-y divide-border/60">
        {rows.map((v) => {
          const outside = new Set(v.outsideCurated)
          return (
            <div key={v.id} className={cx(v.outsideCurated.length ? 'bg-bad/5' : rowTone(v.seals))}>
              <button type="button" aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? null : v.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-left hover:bg-muted/30">
                <span className="min-w-0 flex-1 font-medium">
                  {v.name}
                  {v.archetype && <span className="ml-2 text-[13px] font-normal text-muted-foreground">{v.archetype}</span>}
                </span>
                <span className="text-[13px] text-muted-foreground">{v.days.length} dias</span>
                {v.outsideCurated.length > 0 && <Badge tone="bad">{new Set(v.outsideCurated).size} fora da lista curada</Badge>}
                <SealRow copies={r.copies} seals={v.seals} />
                <span className="text-muted-foreground">{open === v.id ? '▾' : '▸'}</span>
              </button>
              {open === v.id && (
                <div className="px-4 pb-3">
                  {v.outsideCurated.length ? <AlignBtn product={product} gen={r.id} about={`split ${v.id}`} /> : <DiffBlock product={product} r={r} seals={v.seals} about={`split ${v.id}`} />}
                  <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {v.days.map((d, di) => (
                      <div key={`${d.label}-${di}`} className="rounded-md border border-border p-2.5">
                        <div className="mb-1 text-[13px] font-semibold">{d.label}</div>
                        {d.exercises.length > 0 ? (
                          <ol className="space-y-0.5 text-[13px]">
                            {d.exercises.map((x, i) => (
                              <li key={`${x}-${i}`} className={cx(outside.has(x) ? 'text-bad' : 'text-foreground/90')}>
                                {i + 1}. {x}
                                {outside.has(x) && <span className="ml-1 rounded border border-bad/40 bg-bad/15 px-1 text-[12px]">fora da lista curada</span>}
                              </li>
                            ))}
                          </ol>
                        ) : d.slots?.length ? (
                          <ol className="space-y-0.5 text-[13px] text-foreground/90">
                            {d.slots.map((s, i) => (
                              <li key={i}>
                                {i + 1}. {prettyGroup(s.group)} <TierBadge tier={s.tier} />
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <div className="text-[13px] text-muted-foreground">—</div>
                        )}
                      </div>
                    ))}
                  </div>
                  {v.outsideCurated.length > 0 && (
                    <div className="mt-2">
                      <div className="mb-1 text-[13px] text-bad">✕ nomes fora da lista curada — contam como divergência, nunca como sinônimo:</div>
                      <div className="flex flex-wrap gap-1">
                        {[...new Set(v.outsideCurated)].map((x) => (
                          <span key={x} className="rounded border border-bad/40 bg-bad/15 px-1.5 py-0.5 text-[13px] text-bad" title="fora da lista curada">
                            {x} <span className="text-[12px] opacity-80">· fora da lista curada</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}

// --- Periodização --------------------------------------------------------------

const FIELDS = [
  ['sets', 'séries'],
  ['reps', 'reps'],
  ['rir', 'RIR'],
] as const

/** Texto da cópia divergente numa célula ("B.sets" → "script: 4"). */
export function periodCellDiff(w: PeriodWeek, field: 'rir' | 'reps' | 'sets', tier: Tier) {
  return w.cellDiffs.filter((c) => c.cell === `${tier}.${field}`)
}

/** Parâmetros da fase quando o produto os declara por fase (Força p/ Corredores). */
function phaseParams(params?: Record<string, unknown>): string | null {
  if (!params) return null
  const out: string[] = []
  if (typeof params.sets_per_exercise === 'number') out.push(`${params.sets_per_exercise} séries`)
  const reps = params.reps
  if (reps && typeof reps === 'object') {
    const label: Record<string, string> = { strength: 'força', accessory: 'acessório', plyo: 'pliometria' }
    for (const [k, v] of Object.entries(reps as Record<string, unknown>)) if (Array.isArray(v)) out.push(`${label[k] ?? k} ${v.join('–')} reps`)
  }
  if (typeof params.rest_sec === 'number') out.push(`descanso ${params.rest_sec}s`)
  if (typeof params.focus === 'string') out.push(params.focus)
  return out.length ? out.join(' · ') : null
}

function PeriodSection({ product, r, onlyDiff }: SectionProps) {
  const tiers = [...new Set(r.periodization.flatMap((w) => Object.keys(w.byTier)))]
  const rowDiff = (w: PeriodWeek) => hasDiff(w.seals) || w.cellDiffs.length > 0
  const rows = onlyDiff ? r.periodization.filter(rowDiff) : r.periodization
  const phase = (id: string) => r.phases.find((p) => p.id === id)
  const race = r.constraints.weeks?.kind === 'race'
  const title = race ? 'Periodização · conforme a data da prova' : `Periodização · ${r.periodization.length} semanas`
  return (
    <Section id="periodizacao" title={title} count={r.periodization.filter(rowDiff).length}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2 text-[13px] text-muted-foreground">
        <span>fases do produto:</span>
        {r.phases.length ? (
          r.phases.map((p) => (
            <Badge key={p.id} tone={p.deload ? 'info' : 'muted'}>
              {p.name}
              {p.deload && ' · deload'}
            </Badge>
          ))
        ) : (
          <span>—</span>
        )}
      </div>
      {race && !r.periodization.length && <p className="px-4 py-3 text-[13px] text-muted-foreground">As semanas são calculadas conforme a data da prova: o gerador conta para trás a partir dela e distribui as fases acima.</p>}
      {!race && !rows.length && (onlyDiff ? <NoDiff /> : <div className="p-4 text-[13px] text-muted-foreground">—</div>)}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className={cx('w-full text-[15px]', tiers.length ? 'min-w-[860px]' : 'min-w-[560px]')}>
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'pl-4')}>semana · fase</th>
                <th className={th}>volume</th>
                {FIELDS.map(([f, label]) =>
                  tiers.length ? (
                    <th key={f} className={cx(th, 'border-l border-border text-center')} colSpan={tiers.length}>
                      {label} · {tiers.join(' / ')}
                    </th>
                  ) : null,
                )}
                <SealHead copies={r.copies} className="border-l border-border first:border-l" />
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const p = phase(w.phaseId)
                const params = phaseParams(p?.params)
                return (
                  <tr key={w.week} className={cx('border-b border-border/50 align-top last:border-0', w.deload ? 'bg-info/10' : rowTone(w.seals))}>
                    <td className="py-2 pr-2 pl-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-[17px] font-bold">S{w.week}</span>
                        <span className="font-medium">{p?.name ?? w.phaseId}</span>
                        {w.deload && <Badge tone="info">deload</Badge>}
                      </div>
                      {params && <div className="max-w-[420px] text-[13px] text-muted-foreground">{params}</div>}
                      {(hasDiff(w.seals) || w.cellDiffs.length > 0) && (
                        <>
                          {w.cellDiffs.length > 0 ? (
                            <div className="mt-1 text-[13px] text-bad">{w.cellDiffs.length} célula(s) com cópia divergente</div>
                          ) : (
                            <DiffNotes seals={w.seals} />
                          )}
                          <AlignBtn product={product} gen={r.id} about={`periodização S${w.week}`} />
                        </>
                      )}
                    </td>
                    <td className="px-2 py-2 text-[13px]">{dash(w.volume)}</td>
                    {tiers.length > 0 &&
                      FIELDS.flatMap(([f]) =>
                        tiers.map((t, i) => {
                          const d = periodCellDiff(w, f, t)
                          return (
                            <td key={`${f}${t}`} title={d.map((x) => x.text).join(' · ') || undefined} className={cx('px-1.5 py-2 text-center font-mono text-[13px]', i === 0 && 'border-l border-border', d.length > 0 && 'text-bad')}>
                              <span className={cx(d.length > 0 && 'rounded border border-bad/40 bg-bad/15 px-1')}>{dash(w.byTier[t]?.[f])}</span>
                              {d.map((x, j) => (
                                <div key={j} className="mt-0.5 whitespace-nowrap font-sans text-[12px]">
                                  {x.text}
                                </div>
                              ))}
                            </td>
                          )
                        }),
                      )}
                    <SealCells copies={r.copies} seals={w.seals} />
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Restrições ----------------------------------------------------------------

function ConstraintsSection({ product, r, onlyDiff }: SectionProps) {
  const c = r.constraints
  const diff = hasDiff(c.seals)
  const items: [string, string][] = [
    ['semanas do ciclo', weeksLabel(c.weeks)],
    ['dias por semana', c.daysPerWeek?.length ? c.daysPerWeek.join(' ou ') : '—'],
    ['duração da sessão', c.durations?.length ? `${c.durations.join(', ')} min` : '—'],
  ]
  return (
    <Section id="restricoes" title="Restrições" count={diff ? 1 : 0} actions={<SealRow copies={r.copies} seals={c.seals} />}>
      {onlyDiff && !diff ? (
        <NoDiff />
      ) : (
        <div className={cx('px-4 py-3', rowTone(c.seals))}>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
            {items.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] text-muted-foreground">{k}</dt>
                <dd className={cx('text-[15px] font-medium', v === '—' && 'text-muted-foreground')}>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[13px] text-muted-foreground">Só o que está na regra do gerador; o que ela não declara aparece como —. O Lab só oferece estes valores.</p>
          <DiffBlock product={product} r={r} seals={c.seals} about="restrições" />
        </div>
      )}
    </Section>
  )
}

// --- Lesões --------------------------------------------------------------------

function InjuriesSection({ product, r, onlyDiff }: SectionProps) {
  const all = r.injuryRules ?? []
  const rows = onlyDiff ? all.filter((x) => hasDiff(x.seals)) : all
  const regions = regionsOf(r)
  const count = (reg: string, st: InjuryStatus) => r.exercises.filter((e) => (e.injury?.[reg]?.status ?? 'livre') === st).length
  return (
    <Section id="lesoes" title="Lesões · status por região" count={countDiff(all)}>
      <div className="grid gap-px bg-border md:grid-cols-2">
        {regions.map((reg) => {
          const xs = rows.filter((x) => x.region === reg)
          return (
            <div key={reg} className="bg-card p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-lg">{region(reg).icon}</span>
                <span className="font-semibold">{region(reg).label}</span>
                <Badge tone="ok">✅ {count(reg, 'livre')} livre</Badge>
                <Badge tone="warn">⚠ {count(reg, 'adaptar')} adaptar</Badge>
                <Badge tone="bad">🚫 {count(reg, 'bloqueado')} bloqueado</Badge>
              </div>
              {!xs.length && <div className="text-[13px] text-muted-foreground">{onlyDiff ? 'nenhuma divergência' : '—'}</div>}
              <ul className="space-y-2.5">
                {xs.map((x, i) => (
                  <li key={`${x.category}-${i}`} className="text-[15px]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="mr-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">{x.category}</span>
                        {x.text} <ExtraIn e={x} />
                      </div>
                      <SealRow copies={r.copies} seals={x.seals} />
                    </div>
                    <DiffBlock product={product} r={r} seals={x.seals} about={`lesão ${reg}: ${x.category}`} />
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

const prioTone = { P1: 'ok', P2: 'info', P3: 'muted' } as const
type Prio = keyof typeof prioTone

/** Prioridade do método para o limitante: a melhor posição (P1/P2/P3) dele nos templates daquele limitante. */
function priorityOf(r: GeneratorRules, m: RunningMethod, limitante: string): Prio | null {
  const ts = (r.running?.templates ?? []).filter((t) => t.limitante === limitante)
  for (const p of ['p1', 'p2', 'p3'] as const) if (ts.some((t) => t[p] === m.name)) return p.toUpperCase() as Prio
  return null
}

function MethodsSection({ product, r, onlyDiff }: SectionProps) {
  const all = r.running?.methods ?? []
  const rows = onlyDiff ? all.filter((m) => hasDiff(m.seals)) : all
  const limitantes = [...new Set((r.running?.templates ?? []).map((t) => t.limitante))]
  return (
    <Section id="metodos" title={`Métodos · ${all.length}`} count={countDiff(all)}>
      {!rows.length ? (
        <NoDiff />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[15px]">
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'pl-4')}>método</th>
                <th className={th}>zona</th>
                {limitantes.map((l) => (
                  <th key={l} className={cx(th, 'text-center')}>
                    {l}
                  </th>
                ))}
                <SealHead copies={r.copies} />
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.name} className={cx('border-b border-border/50 align-top last:border-0', rowTone(m.seals))}>
                  <td className="py-2 pr-2 pl-4">
                    <div className="font-medium">{m.name}</div>
                    {typeof m.format === 'string' && <div className="text-[13px] text-muted-foreground">{m.format}</div>}
                    <DiffBlock product={product} r={r} seals={m.seals} about={`método ${m.name}`} />
                  </td>
                  <td className="px-2 py-2 text-[13px]">{dash(m.zone)}</td>
                  {limitantes.map((l) => {
                    const p = priorityOf(r, m, l)
                    return (
                      <td key={l} className="px-2 py-2 text-center">
                        {p ? <Badge tone={prioTone[p]}>{p}</Badge> : <span className="text-muted-foreground/40">—</span>}
                      </td>
                    )
                  })}
                  <SealCells copies={r.copies} seals={m.seals} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">Prioridade por limitante (dos templates): P1 = essencial · P2 = importante · P3 = complemento.</p>
    </Section>
  )
}

function TemplatesSection({ product, r, onlyDiff }: SectionProps) {
  const all = r.running?.templates ?? []
  const objetivos = [...new Set(all.map((x) => x.objetivo))]
  const limitantes = [...new Set(all.map((x) => x.limitante))]
  const anyDiff = all.some((x) => hasDiff(x.seals))
  return (
    <Section id="templates" title="Templates · limitante × objetivo" count={countDiff(all)}>
      <p className="border-b border-border px-4 py-2 text-[13px] text-muted-foreground">Semanas: conforme a data da prova.</p>
      {onlyDiff && !anyDiff ? (
        <NoDiff />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] table-fixed text-[13px]">
            <thead>
              <tr className={headRow}>
                <th className={cx(th, 'w-28 pl-4')}>limitante</th>
                {objetivos.map((o) => (
                  <th key={o} className={th}>
                    {o}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {limitantes.map((l) => (
                <tr key={l} className="border-b border-border/50 align-top last:border-0">
                  <td className="py-2 pr-2 pl-4 font-medium">{l}</td>
                  {objetivos.map((o) => {
                    const x = all.find((y) => y.limitante === l && y.objetivo === o)
                    if (!x)
                      return (
                        <td key={o} className="px-1.5 py-1.5 text-muted-foreground/40">
                          —
                        </td>
                      )
                    const bad = hasDiff(x.seals)
                    if (onlyDiff && !bad) return <td key={o} />
                    return (
                      <td key={o} className="px-1.5 py-1.5">
                        <div className={cx('rounded-md border p-2', bad ? 'border-bad/40 bg-bad/10' : 'border-border')}>
                          {(['p1', 'p2', 'p3'] as const).map((p) => (
                            <div key={p}>
                              <span className="font-mono text-muted-foreground">{p.toUpperCase()}</span> {dash(x[p])}
                            </div>
                          ))}
                          {x.kmRange && (
                            <div className="mt-1 text-muted-foreground">
                              {Object.entries(x.kmRange)
                                .map(([f, km]) => `${f}×: ${km} km`)
                                .join(' · ')}
                            </div>
                          )}
                          <SealRow copies={r.copies} seals={x.seals} className="mt-1.5" />
                          <DiffBlock product={product} r={r} seals={x.seals} about={`template ${l} × ${o}`} />
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}
