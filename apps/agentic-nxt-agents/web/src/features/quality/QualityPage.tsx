import { useState } from 'react'
import { Link } from 'react-router'
import { Badge, Btn, Card, Loading, PageHeader } from '~/components/ui'
import { ago, cx, ms, pct } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { getQuality, runQualityAction, runVerify } from './api'
import type { SkillSuite } from './types'

export function QualityPage() {
  const { data } = useApi(getQuality)
  const [jobs, setJobs] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState<SkillSuite | null>(null)
  if (!data) return <Loading />

  const fire = async (key: string, p: Promise<{ jobId: string }>) => {
    const { jobId } = await p
    setJobs((j) => ({ ...j, [key]: jobId }))
  }

  return (
    <>
      <PageHeader
        title="Qualidade"
        subtitle="Suites de eval por skill (grade_runs.py) e pnpm verify por script — base × last."
        actions={<Btn onClick={() => data.suites.forEach((s) => void fire(`eval:${s.skill}`, runQualityAction('eval', s.skill)))}>rodar todos os evals</Btn>}
      />
      <Card title="Skills · base × last" pad={false}>
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">skill</th>
              <th className="px-2 py-2 text-right font-medium">evals</th>
              <th className="px-2 py-2 text-right font-medium">base</th>
              <th className="px-2 py-2 text-right font-medium">last</th>
              <th className="px-2 py-2 text-right font-medium">Δ</th>
              <th className="px-2 py-2 font-medium">tendência</th>
              <th className="px-2 py-2 font-medium">falhando</th>
              <th className="px-4 py-2 text-right font-medium">ações</th>
            </tr>
          </thead>
          <tbody>
            {data.suites.map((s) => {
              const delta = s.last.passRate - s.base.passRate
              return (
                <tr key={s.skill} className="border-b border-border/60 last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-2.5">
                    <div className="font-mono text-xs">{s.skill}</div>
                    <div className="text-[11px] text-muted-foreground">
                      last {ago(s.last.at)} @{s.last.sha}{' '}
                      {s.last.source === 'worktree' && (
                        <Link to={`/works/${s.last.workId}`}>
                          <Badge tone="warn">{s.last.workId}</Badge>
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs text-muted-foreground">{s.evals}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs text-muted-foreground" title={`@${s.base.sha} · ${ago(s.base.at)}`}>
                    {pct(s.base.passRate)}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    <PassBar v={s.last.passRate} />
                  </td>
                  <td className={cx('px-2 py-2.5 text-right font-mono text-xs', delta > 0 ? 'text-ok' : delta < 0 ? 'text-bad' : 'text-muted-foreground')}>
                    {delta > 0 ? '+' : delta < 0 ? '−' : '±'}
                    {Math.abs(Math.round(delta * 100))}
                  </td>
                  <td className="px-2 py-2.5">
                    <Spark values={s.trend} base={s.base.passRate} />
                  </td>
                  <td className="max-w-[220px] px-2 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {s.failing.length ? s.failing.map((f) => <Badge key={f} tone="bad" className="font-mono">{f}</Badge>) : <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      <Btn size="sm" onClick={() => void fire(`eval:${s.skill}`, runQualityAction('eval', s.skill))}>
                        {jobs[`eval:${s.skill}`] ? '⏳ eval' : 'rodar eval'}
                      </Btn>
                      <Btn size="sm" variant="ghost" onClick={() => void fire(`review:${s.skill}`, runQualityAction('review', s.skill))}>
                        {jobs[`review:${s.skill}`] ? '⏳ review' : 'gerar review'}
                      </Btn>
                      <Btn size="sm" variant={delta > 0 ? 'primary' : 'outline'} disabled={delta <= 0} onClick={() => setConfirm(s)}>
                        promover
                      </Btn>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>

      <Card title="pnpm verify por script (nxtapp-vps/packages)" pad={false} className="mt-5">
        <div className="grid grid-cols-2 gap-px bg-border">
          {data.verify.map((v) => (
            <div key={v.script} className="flex items-center gap-3 bg-card px-4 py-2.5">
              <span className={cx('flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', v.status === 'pass' ? 'bg-ok/20 text-ok' : v.status === 'fail' ? 'bg-bad/20 text-bad' : 'bg-warn/20 text-warn')}>
                {v.status === 'pass' ? '✓' : v.status === 'fail' ? '✕' : '!'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-xs">{v.script}</div>
                <div className={cx('truncate text-[11px]', v.status === 'pass' ? 'text-muted-foreground' : v.status === 'fail' ? 'text-bad' : 'text-warn')}>
                  {v.total ? `${v.passed}/${v.total}` : 'não rodou'} · {ms(v.durationMs)} · {ago(v.at)}
                  {v.note && ` · ${v.note}`}
                </div>
              </div>
              <Btn size="sm" variant="ghost" onClick={() => void fire(`verify:${v.script}`, runVerify(v.script))}>
                {jobs[`verify:${v.script}`] ? '⏳' : '▶ verify'}
              </Btn>
            </div>
          ))}
        </div>
      </Card>

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70" onClick={() => setConfirm(null)}>
          <div className="w-[460px] rounded-lg border border-border bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-bold">Promover {confirm.skill}?</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              O <b>last</b> ({pct(confirm.last.passRate)} @{confirm.last.sha}) vira a nova <b>base</b> (hoje {pct(confirm.base.passRate)} @{confirm.base.sha}). Isso só muda a referência de
              qualidade local — <span className="text-bad">não publica skill, não faz seed nem deploy</span>.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Btn onClick={() => setConfirm(null)}>cancelar</Btn>
              <Btn
                variant="primary"
                onClick={() => {
                  void fire(`promote:${confirm.skill}`, runQualityAction('promote', confirm.skill))
                  setConfirm(null)
                }}
              >
                confirmar promoção
              </Btn>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function PassBar({ v }: { v: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded bg-muted">
        <span className={cx('block h-full', v >= 0.95 ? 'bg-ok' : v >= 0.85 ? 'bg-warn' : 'bg-bad')} style={{ width: `${v * 100}%` }} />
      </span>
      {pct(v)}
    </span>
  )
}

function Spark({ values, base }: { values: number[]; base: number }) {
  const w = 96
  const h = 24
  const lo = Math.min(...values, base) - 0.03
  const hi = Math.max(...values, base) + 0.01
  const x = (i: number) => (values.length === 1 ? w / 2 : (i / (values.length - 1)) * (w - 4) + 2)
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)
  const last = values[values.length - 1]
  return (
    <svg width={w} height={h} className="overflow-visible">
      <line x1={0} x2={w} y1={y(base)} y2={y(base)} stroke="var(--border)" strokeDasharray="2 2" />
      <polyline fill="none" stroke="var(--primary)" strokeWidth={1.5} points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
      <circle cx={x(values.length - 1)} cy={y(last)} r={2.5} fill={last >= base ? 'var(--color-ok)' : 'var(--color-bad)'} />
    </svg>
  )
}
