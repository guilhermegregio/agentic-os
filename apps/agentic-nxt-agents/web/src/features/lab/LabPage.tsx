import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Badge, Btn, Card, Chips, Field, inputCls, Loading, PageHeader, Tabs } from '~/components/ui'
import { ago, cx, ms, pct, usd } from '~/lib/format'
import type { Injury, JointLimitation, RunInput, SessionTime, SkillLevel, Weekday } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { generate, getCatalog, listHistory } from './api'
import type { Preset, SourceOption, TargetOption } from './types'

const skillLevels: { value: SkillLevel; label: string }[] = [
  { value: 'beginner', label: 'beginner' },
  { value: 'intermediate', label: 'intermediate' },
  { value: 'advanced', label: 'advanced' },
]
const injuries: { value: Injury; label: string }[] = [
  { value: 'none', label: 'none' },
  { value: 'healed', label: 'healed' },
  { value: 'active', label: 'active' },
]
const joints: { value: JointLimitation; label: string }[] = (['knee', 'ankle', 'shoulder', 'hip', 'spine', 'other'] as const).map((v) => ({ value: v, label: v }))
const sessionTimes: { value: SessionTime; label: string }[] = (['under-30', '30-45', '45-60', 'over-60'] as const).map((v) => ({ value: v, label: v }))
const days: { value: Weekday; label: string }[] = [
  { value: 'mon', label: 'seg' },
  { value: 'tue', label: 'ter' },
  { value: 'wed', label: 'qua' },
  { value: 'thu', label: 'qui' },
  { value: 'fri', label: 'sex' },
  { value: 'sat', label: 'sáb' },
  { value: 'sun', label: 'dom' },
]

const initial: RunInput = {
  anamnese: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'], sessionTime: 'over-60', weeklyDays: 4, availableDays: ['mon', 'tue', 'thu', 'fri'] },
  semana: 1,
  seed: 4242,
  includeWarmup: true,
  includeMobility: true,
  mobilityMinutes: 15,
}

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x])

export function LabPage() {
  const navigate = useNavigate()
  const { data: cat } = useApi(getCatalog)
  const { data: hist } = useApi(listHistory)
  const [targetId, setTargetId] = useState('treino-from-anamnese')
  const [sourceKey, setSourceKey] = useState('w-014')
  const [input, setInput] = useState<RunInput>(initial)
  const [preset, setPreset] = useState<string>('avancado-ombro')
  const [mode, setMode] = useState<'single' | 'batch'>('single')
  const [batchWeeks, setBatchWeeks] = useState<number[]>([1, 2, 3, 4, 5, 6])
  const [batchSeeds, setBatchSeeds] = useState('4242, 7, 99')
  const [busy, setBusy] = useState(false)

  const target = cat?.targets.find((t) => t.id === targetId)
  const source = cat?.sources.find((s) => (s.workId ?? 'main') === sourceKey)
  const a = input.anamnese
  const setA = (patch: Partial<RunInput['anamnese']>) => setInput((i) => ({ ...i, anamnese: { ...i.anamnese, ...patch } }))
  const seeds = batchSeeds.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  const total = mode === 'batch' ? batchWeeks.length * seeds.length : 1
  const daysMismatch = a.availableDays.length < a.weeklyDays

  const request = useMemo(
    () =>
      target && source
        ? {
            target: { kind: target.kind, id: target.id },
            source: source.kind === 'main' ? { kind: 'main' as const } : { kind: 'worktree' as const, workId: source.workId },
            input,
            ...(mode === 'batch' ? { batch: { semanas: batchWeeks, seeds } } : {}),
          }
        : null,
    [target, source, input, mode, batchWeeks, seeds.join()],
  )

  const applyPreset = (p: Preset) => {
    setPreset(p.id)
    setInput((i) => ({ ...i, ...p.input, anamnese: { ...i.anamnese, ...p.input.anamnese } }))
  }

  if (!cat) return <Loading />
  const groups = [...new Set(cat.targets.map((t) => t.group))]

  return (
    <>
      <PageHeader title="Lab" subtitle="Gerar treinos de um script determinístico ou workflow Mastra local, a partir da main ou do worktree de um trabalho." />
      <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-5">
        <div className="space-y-5">
          <Card title="Alvo e origem">
            <div className="grid grid-cols-2 gap-4">
              <Field label="alvo" hint={target?.kind === 'mastra' ? 'Mastra local — nunca Postgres de prod' : 'determinístico: mesma seed → mesmo treino'}>
                <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className={inputCls}>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {cat.targets.filter((t) => t.group === g).map((t: TargetOption) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
              <Field label="origem" hint={source?.branch ? <span className="font-mono">{source.branch}</span> : 'código da main dos três repos'}>
                <select value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} className={inputCls}>
                  {cat.sources.map((s: SourceOption) => (
                    <option key={s.workId ?? 'main'} value={s.workId ?? 'main'}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          <Card title="Anamnese de musculação" actions={<Badge>anamnese-core · student-anamnese.ts</Badge>}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4">
              <Field label="skillLevel">
                <Chips value={a.skillLevel} options={skillLevels} onToggle={(v) => setA({ skillLevel: v })} />
              </Field>
              <Field label="injury">
                <Chips value={a.injury} options={injuries} onToggle={(v) => setA({ injury: v, jointLimitation: v === 'none' ? [] : a.jointLimitation })} />
              </Field>
              <Field label="jointLimitation[]" hint={a.injury === 'none' ? 'só com injury ≠ none' : undefined}>
                <div className={cx(a.injury === 'none' && 'pointer-events-none opacity-40')}>
                  <Chips multi value={a.jointLimitation} options={joints} onToggle={(v) => setA({ jointLimitation: toggle(a.jointLimitation, v) })} />
                </div>
              </Field>
              <Field label="sessionTime">
                <Chips value={a.sessionTime} options={sessionTimes} onToggle={(v) => setA({ sessionTime: v })} />
              </Field>
              <Field label="weeklyDays">
                <Chips value={a.weeklyDays} options={[2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}x` }))} onToggle={(v) => setA({ weeklyDays: v })} />
              </Field>
              <Field label="availableDays[]" hint={daysMismatch ? <span className="text-warn">menos dias disponíveis que weeklyDays</span> : undefined}>
                <Chips multi value={a.availableDays} options={days} onToggle={(v) => setA({ availableDays: toggle(a.availableDays, v) })} />
              </Field>
            </div>
          </Card>

          <Card title="Semana, seed e add-ons">
            <div className="grid grid-cols-[auto_180px_minmax(0,1fr)] items-start gap-6">
              <Field label="semana (mesociclo de 6)">
                <Chips value={input.semana} options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `S${n}` }))} onToggle={(v) => setInput({ ...input, semana: v })} />
              </Field>
              <Field label="seed">
                <div className="flex gap-1">
                  <input type="number" value={input.seed} onChange={(e) => setInput({ ...input, seed: Number(e.target.value) })} className={cx(inputCls, 'font-mono')} />
                  <Btn onClick={() => setInput({ ...input, seed: Math.floor(Math.random() * 99999) })} title="seed aleatória">
                    🎲
                  </Btn>
                </div>
              </Field>
              <div className={cx('space-y-2', !target?.addons && 'pointer-events-none opacity-40')}>
                <span className="block text-xs font-medium text-muted-foreground">warmup / mobility {!target?.addons && '(alvo não suporta)'}</span>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={input.includeWarmup} onChange={(e) => setInput({ ...input, includeWarmup: e.target.checked })} className="accent-[var(--primary)]" />
                  includeWarmup
                </label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={input.includeMobility} onChange={(e) => setInput({ ...input, includeMobility: e.target.checked })} className="accent-[var(--primary)]" />
                    includeMobility
                  </label>
                  <div className={cx(!input.includeMobility && 'pointer-events-none opacity-40')}>
                    <Chips value={input.mobilityMinutes} options={([5, 10, 15] as const).map((n) => ({ value: n, label: `${n} min` }))} onToggle={(v) => setInput({ ...input, mobilityMinutes: v })} />
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Presets">
            <div className="flex flex-col gap-1.5">
              {cat.presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={cx('rounded-md border px-3 py-2 text-left text-sm', preset === p.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40')}
                >
                  {p.label}
                </button>
              ))}
              <Btn size="sm" variant="ghost" className="mt-1 self-start">+ salvar atual como preset</Btn>
            </div>
          </Card>
          <Card title="Gerar" actions={<Tabs value={mode} onChange={setMode} items={[{ value: 'single', label: 'um run' }, { value: 'batch', label: 'lote' }]} />}>
            {mode === 'batch' && (
              <div className="mb-3 space-y-3">
                <Field label="semanas">
                  <Chips multi value={batchWeeks} options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `S${n}` }))} onToggle={(v) => setBatchWeeks(toggle(batchWeeks, v).sort())} />
                </Field>
                <Field label="seeds (vírgula)">
                  <input value={batchSeeds} onChange={(e) => setBatchSeeds(e.target.value)} className={cx(inputCls, 'font-mono')} />
                </Field>
              </div>
            )}
            <pre className="max-h-48 overflow-auto rounded-md bg-background p-2 font-mono text-[10px] leading-snug text-muted-foreground">{JSON.stringify(request, null, 1)}</pre>
            <Btn
              variant="primary"
              className="mt-3 w-full"
              disabled={!request || busy || total === 0}
              onClick={async () => {
                if (!request) return
                setBusy(true)
                const { runIds } = await generate(request)
                setBusy(false)
                navigate(`/runs/${runIds[0]}`)
              }}
            >
              {busy ? 'gerando…' : total > 1 ? `gerar ${total} runs` : 'gerar run'}
            </Btn>
          </Card>
        </div>
      </div>

      <Card title="Histórico" pad={false} className="mt-5">
        {!hist ? (
          <Loading />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">run</th>
                <th className="px-2 py-2 font-medium">alvo</th>
                <th className="px-2 py-2 font-medium">origem</th>
                <th className="px-2 py-2 font-medium">input</th>
                <th className="px-2 py-2 font-medium">resultado</th>
                <th className="px-2 py-2 text-right font-medium">duração / custo</th>
                <th className="px-4 py-2 text-right font-medium">quando</th>
              </tr>
            </thead>
            <tbody>
              {hist.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className="px-4 py-2.5 font-mono text-xs">
                    <Link to={`/runs/${r.status === 'failed' ? 'run-0142' : r.id}`} className="text-primary hover:underline">
                      {r.id}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5 text-xs">
                    <Badge tone={r.target.kind === 'mastra' ? 'accent' : 'info'}>{r.target.kind}</Badge> <span className="font-mono">{r.target.id}</span>
                  </td>
                  <td className="px-2 py-2.5 text-xs">{r.source.kind === 'main' ? <Badge>main</Badge> : <Badge tone="warn">{r.source.workId}</Badge>}</td>
                  <td className="px-2 py-2.5 text-xs text-muted-foreground">
                    {r.input.anamnese.skillLevel} · {r.input.anamnese.weeklyDays}x · S{r.input.semana} · seed {r.seed}
                    {r.input.includeWarmup && ' · +warmup'}
                    {r.input.includeMobility && ` · +mob ${r.input.mobilityMinutes}`}
                  </td>
                  <td className="max-w-[320px] px-2 py-2.5 text-xs">
                    {r.status === 'failed' ? (
                      <span className="text-bad">✕ {r.title}</span>
                    ) : (
                      <span>
                        <span className={cx('mr-2 font-mono', (r.passRate ?? 0) < 1 ? 'text-warn' : 'text-ok')}>{r.passRate != null ? pct(r.passRate) : '—'}</span>
                        <span className="text-muted-foreground">{r.title}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs text-muted-foreground">
                    {ms(r.durationMs)} · {usd(r.costUsd)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">{ago(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
