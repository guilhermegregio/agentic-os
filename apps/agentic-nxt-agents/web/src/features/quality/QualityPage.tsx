import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { DenyNote, GuardBtn, useCan } from '~/components/access'
import { Badge, Btn, Card, Loading, PageHeader } from '~/components/ui'
import { listWorks } from '~/features/works/api'
import { ago, cx, ms, pct } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { getJob, getQuality, reviewUrl, runQualityAction, runVerify } from './api'
import type { QualityAction, QualityJob, SkillSuite, SuitePoint, VerifyResult } from './types'

const key = (action: string, subject: string) => `${action}:${subject}`

export function QualityPage() {
  const [workId, setWorkId] = useState('')
  const { data: works } = useApi(listWorks)
  const { data, error, reload } = useApi(() => getQuality(workId || undefined), [workId])
  const [jobs, setJobs] = useState<Record<string, QualityJob>>({})
  const [fail, setFail] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<SkillSuite | null>(null)

  // jobs da versão vindos do server (inclusive de antes do reload da página)
  useEffect(() => {
    if (!data) return
    setJobs((cur) => {
      const next = { ...cur }
      for (const j of [...data.jobs].reverse()) if (!next[key(j.action, j.subject)] || next[key(j.action, j.subject)].startedAt <= j.startedAt) next[key(j.action, j.subject)] = j
      return next
    })
  }, [data])

  // acompanha os jobs rodando; quando um termina, recarrega o relatório
  const running = Object.values(jobs).filter((j) => j.status === 'running')
  useEffect(() => {
    if (!running.length) return
    const t = setTimeout(async () => {
      let ended = false
      const fresh = await Promise.all(running.map((j) => getJob(j.id).catch(() => j)))
      setJobs((cur) => {
        const next = { ...cur }
        for (const j of fresh) {
          if (j.status !== 'running') ended = true
          next[key(j.action, j.subject)] = j
        }
        return next
      })
      if (ended) reload()
    }, 1500)
    return () => clearTimeout(t)
  }, [running.map((j) => j.id).join(','), reload])

  useEffect(() => {
    setJobs({})
    setFail(null)
  }, [workId])

  if (error && !data)
    return (
      <>
        <PageHeader title="Qualidade" />
        <Card title="Não deu para ler a qualidade">
          <div role="alert" className="text-[15px] text-bad">
            {error}
          </div>
        </Card>
      </>
    )
  if (!data) return <Loading />

  const inWork = data.source.kind === 'worktree'
  const fire = async (k: string, p: Promise<{ job: QualityJob }>) => {
    setFail(null)
    try {
      const { job } = await p
      setJobs((j) => ({ ...j, [k]: job }))
    } catch (e) {
      setFail(e instanceof Error ? e.message : String(e))
    }
  }
  const act = (action: QualityAction, skill: string, confirmWith?: string) =>
    void fire(key(action, skill), runQualityAction(action, skill, { workId: workId || undefined, ...(confirmWith ? { confirm: confirmWith } : {}) }))
  const open = (works ?? []).filter((w) => w.status !== 'published')
  const evalable = data.suites.filter((s) => s.last)

  return (
    <>
      <PageHeader
        title="Qualidade"
        subtitle="Suites de eval por skill (grade_runs.py) e pnpm verify por script — base × último."
        actions={
          <>
            <select value={workId} onChange={(e) => setWorkId(e.target.value)} className="h-9 min-w-0 max-w-full rounded-md md:max-w-[22rem] border border-input bg-secondary px-2 text-[15px]" aria-label="versão">
              <option value="">No ar (main) — só leitura</option>
              {open.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.id} · {w.title}
                </option>
              ))}
            </select>
            <GuardBtn cap="lab:script" note="right" disabled={!evalable.length} onClick={() => evalable.forEach((s) => act('eval', s.skill))}>
              rodar todos os evals
            </GuardBtn>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        <span>skills de</span>
        <span className="break-all font-mono text-foreground">{data.source.agentsRoot}</span>
        <Badge tone={data.source.agentsWorktree ? 'warn' : 'ok'}>{data.source.agentsWorktree ? `worktree ${data.source.workId}` : 'main'}</Badge>
        <span>· scripts de</span>
        <span className="break-all font-mono text-foreground">{data.source.mastraRoot}</span>
        <Badge tone={data.source.mastraWorktree ? 'warn' : 'ok'}>{data.source.mastraWorktree ? `worktree ${data.source.workId}` : 'main'}</Badge>
        {!inWork && <span>· na main o eval corrige uma cópia fora do repo; snapshot e promover só dentro de um trabalho.</span>}
        {inWork && !data.source.agentsWorktree && <span className="text-warn">· este trabalho não tem worktree do nxt-training-agents: eval/snapshot/promover recusam.</span>}
      </div>
      {fail && (
        <div role="alert" className="mb-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">
          {fail}
        </div>
      )}

      <Card title="Skills · base × último" pad={false}>
        <table className="hidden w-full text-[15px] md:table">
          <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">skill</th>
              <th className="px-2 py-2 text-right font-medium">evals</th>
              <th className="px-2 py-2 text-right font-medium">base</th>
              <th className="px-2 py-2 text-right font-medium">último</th>
              <th className="px-2 py-2 text-right font-medium">Δ</th>
              <th className="px-2 py-2 font-medium">tendência</th>
              <th className="px-2 py-2 font-medium">falhando</th>
              <th className="px-4 py-2 text-right font-medium">ações</th>
            </tr>
          </thead>
          <tbody>
            {data.suites.map((s) => {
              const delta = s.delta
              const ev = jobs[key('eval', s.skill)]
              return (
                <tr key={s.skill} className="border-b border-border/60 align-top last:border-0 hover:bg-muted/30">
                  <td className="max-w-[320px] px-4 py-2.5">
                    <SuiteInfo s={s} jobs={jobs} workId={workId} />
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[13px] text-muted-foreground">{s.evals}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-[13px] text-muted-foreground" title={s.base ? `@${s.base.sha ?? '?'} · ${s.base.at ? ago(s.base.at) : ''}` : undefined}>
                    {s.base ? pct(s.base.passRate) : '—'}
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono text-[13px]">{s.last ? <PassBar v={ev?.status === 'ok' && ev.passRate != null ? ev.passRate : s.last.passRate} /> : '—'}</td>
                  <td className={cx('px-2 py-2.5 text-right font-mono text-[13px]', delta == null ? 'text-muted-foreground' : delta > 0 ? 'text-ok' : delta < 0 ? 'text-bad' : 'text-muted-foreground')}>
                    {delta == null ? '—' : `${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(Math.round(delta * 100))}`}
                  </td>
                  <td className="px-2 py-2.5">{s.trend.length ? <Spark points={s.trend} base={s.base?.passRate ?? null} /> : <span className="text-[13px] text-muted-foreground">—</span>}</td>
                  <td className="max-w-[240px] px-2 py-2.5">
                    <Failing cases={s.failing} total={s.evals} />
                  </td>
                  <td className="px-4 py-2.5">
                    <SuiteActions s={s} jobs={jobs} agentsWorktree={data.source.agentsWorktree} act={act} onPromote={() => setConfirm(s)} className="ml-auto" />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {/* celular: cartões (depois da tabela no DOM: no desktop o primeiro match é a tabela) */}
        <div className="divide-y divide-border/60 md:hidden">
          {data.suites.map((s) => (
            <SuiteCard key={s.skill} s={s} jobs={jobs} workId={workId} agentsWorktree={data.source.agentsWorktree} act={act} onPromote={() => setConfirm(s)} />
          ))}
        </div>
        {!data.suites.length && <div className="p-4 text-[15px] text-muted-foreground">Nenhuma skill com evaluations/ em {data.source.agentsRoot}.</div>}
      </Card>

      <Card title={`pnpm verify por script (${data.source.mastraWorktree ? `worktree ${data.source.workId}` : 'nxtapp-vps main'}/packages)`} pad={false} className="mt-5">
        <div className="grid grid-cols-1 gap-px bg-border md:grid-cols-2">
          {data.verify.map((v) => (
            <VerifyRow key={v.script} v={v} job={jobs[key('verify', v.script)]} onRun={() => void fire(key('verify', v.script), runVerify(v.script, workId || undefined))} />
          ))}
        </div>
      </Card>

      {confirm && (
        <PromoteDialog
          suite={confirm}
          workId={workId}
          onCancel={() => setConfirm(null)}
          onConfirm={(typed) => {
            act('promote', confirm.skill, typed)
            setConfirm(null)
          }}
        />
      )}
    </>
  )
}

type ActFn = (action: QualityAction, skill: string, confirmWith?: string) => void
type SuiteProps = { s: SkillSuite; jobs: Record<string, QualityJob>; workId: string; agentsWorktree: boolean; act: ActFn; onPromote: () => void }

/** Celular: uma skill por cartão (a tabela de 8 colunas não cabe em 390 px). */
function SuiteCard({ s, jobs, workId, agentsWorktree, act, onPromote }: SuiteProps) {
  const ev = jobs[key('eval', s.skill)]
  const delta = s.delta
  return (
    <div className="space-y-2 px-4 py-3">
      <SuiteInfo s={s} jobs={jobs} workId={workId} />
      <dl className="grid grid-cols-4 gap-2 text-[13px]">
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">evals</dt>
          <dd className="font-mono text-muted-foreground">{s.evals}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">base</dt>
          <dd className="font-mono text-muted-foreground">{s.base ? pct(s.base.passRate) : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">último</dt>
          <dd className="font-mono">{s.last ? pct(ev?.status === 'ok' && ev.passRate != null ? ev.passRate : s.last.passRate) : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-muted-foreground">Δ</dt>
          <dd className={cx('font-mono', delta == null ? 'text-muted-foreground' : delta > 0 ? 'text-ok' : delta < 0 ? 'text-bad' : 'text-muted-foreground')}>
            {delta == null ? '—' : `${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(Math.round(delta * 100))}`}
          </dd>
        </div>
      </dl>
      {s.trend.length > 0 && <Spark points={s.trend} base={s.base?.passRate ?? null} />}
      <Failing cases={s.failing} total={s.evals} />
      <SuiteActions s={s} jobs={jobs} agentsWorktree={agentsWorktree} act={act} onPromote={onPromote} className="w-full" />
    </div>
  )
}

/** Nome da skill, último, problemas e jobs (célula "skill" da tabela e topo do cartão). */
function SuiteInfo({ s, jobs, workId }: { s: SkillSuite; jobs: Record<string, QualityJob>; workId: string }) {
  const jobLines = (['eval', 'snapshot', 'review', 'promote'] as const).map((a) => jobs[key(a, s.skill)]).filter((j): j is QualityJob => !!j)
  return (
    <>
      <div className="break-all font-mono text-[13px]">{s.skill}</div>
      <div className="text-[13px] text-muted-foreground">
        {s.last ? (
          <>
            último {s.last.at ? ago(s.last.at) : '—'}
            {s.last.sha && ` @${s.last.sha}`}{' '}
            {s.last.source === 'worktree' && (
              <Link to={`/works/${s.last.workId}`}>
                <Badge tone="warn">{s.last.workId}</Badge>
              </Link>
            )}
          </>
        ) : (
          'sem último'
        )}
        {s.iteration && (
          <span className="ml-1" title="iteração local (não versionada)">
            · {s.iteration.name}
            {s.iteration.passRate != null && ` ${pct(s.iteration.passRate)}`}
          </span>
        )}
      </div>
      {s.problems.length > 0 && <div className="text-[13px] text-warn">{s.problems.join(' · ')}</div>}
      {jobLines.map((j) => (
        <JobLine key={j.id} job={j} />
      ))}
      {jobs[key('review', s.skill)]?.status === 'ok' && (
        <a href={reviewUrl(s.skill, workId || undefined)} target="_blank" rel="noreferrer" className="text-[13px] text-primary">
          abrir review (base × último) ↗
        </a>
      )}
    </>
  )
}

/** Ações por skill. eval/review rodam (`lab:script`); snapshot/promover reescrevem a base (`qualidade:promover`). */
function SuiteActions({ s, jobs, agentsWorktree, act, onPromote, className }: Omit<SuiteProps, 'workId'> & { className?: string }) {
  const ev = jobs[key('eval', s.skill)]
  const delta = s.delta
  return (
    <div className={cx('grid grid-cols-2 gap-1.5 whitespace-nowrap md:w-max', className)}>
      <GuardBtn cap="lab:script" note="none" size="sm" disabled={ev?.status === 'running'} onClick={() => act('eval', s.skill)}>
        {ev?.status === 'running' ? '⏳ eval' : 'rodar eval'}
      </GuardBtn>
      <GuardBtn
        cap="qualidade:promover"
        note="none"
        size="sm"
        variant="ghost"
        disabled={!agentsWorktree || jobs[key('snapshot', s.skill)]?.status === 'running'}
        title={agentsWorktree ? 'iteração mais nova → last (no worktree)' : 'snapshot escreve arquivo versionado: escolha um trabalho'}
        onClick={() => act('snapshot', s.skill)}
      >
        snapshot
      </GuardBtn>
      <GuardBtn cap="lab:script" note="none" size="sm" variant="ghost" disabled={jobs[key('review', s.skill)]?.status === 'running'} onClick={() => act('review', s.skill)}>
        {jobs[key('review', s.skill)]?.status === 'running' ? '⏳ review' : 'gerar review'}
      </GuardBtn>
      <GuardBtn
        cap="qualidade:promover"
        note="none"
        size="sm"
        variant={delta != null && delta > 0 ? 'primary' : 'outline'}
        disabled={!agentsWorktree || !s.last}
        title={agentsWorktree ? 'o último vira a nova base (pede confirmação)' : 'promover escreve arquivo versionado: escolha um trabalho'}
        onClick={onPromote}
      >
        promover
      </GuardBtn>
      <PromoteNote />
    </div>
  )
}

/** Motivo visível quando falta `qualidade:promover` (os botões ficam desabilitados com 🔒). */
function PromoteNote() {
  const can = useCan()
  if (can('qualidade:promover') && can('lab:script')) return null
  return <DenyNote cap={can('lab:script') ? 'qualidade:promover' : 'lab:script'} className="col-span-2 whitespace-normal" />
}

const SHOW_FAILING = 6

/** Casos falhando do último: os primeiros como badge, o resto no "+N" (lista completa no title). */
function Failing({ cases, total }: { cases: string[]; total: number }) {
  if (!cases.length) return <span className="text-[13px] text-muted-foreground">—</span>
  const rest = cases.length - SHOW_FAILING
  return (
    <div className="flex flex-wrap gap-1" title={cases.join('\n')}>
      <span className="w-full text-xs text-muted-foreground">
        {cases.length}
        {total ? `/${total}` : ''} caso(s) com alguma verificação falhando
      </span>
      {cases.slice(0, SHOW_FAILING).map((f) => (
        <Badge key={f} tone="bad" className="max-w-[220px] truncate font-mono">
          {f}
        </Badge>
      ))}
      {rest > 0 && <Badge tone="muted">+{rest}</Badge>}
    </div>
  )
}

function JobLine({ job }: { job: QualityJob }) {
  const tone = job.status === 'running' ? 'text-muted-foreground' : job.status === 'ok' ? 'text-ok' : 'text-bad'
  return (
    <div className={cx('mt-0.5 truncate font-mono text-xs', tone)} title={[job.cmd, ...(job.log ?? []).slice(-6)].join('\n')}>
      {job.action}: {job.status === 'running' ? 'rodando…' : (job.summary ?? job.status)}
    </div>
  )
}

const VERIFY_ICON: Record<VerifyResult['status'], { icon: string; cls: string; text: string }> = {
  pass: { icon: '✓', cls: 'bg-ok/20 text-ok', text: 'text-muted-foreground' },
  fail: { icon: '✕', cls: 'bg-bad/20 text-bad', text: 'text-bad' },
  error: { icon: '⚠', cls: 'bg-warn/20 text-warn', text: 'text-warn' },
  // nunca rodou = ausente: o mesmo — do resto do app
  never: { icon: '—', cls: 'bg-muted text-muted-foreground', text: 'text-muted-foreground' },
  running: { icon: '⏳', cls: 'bg-muted text-muted-foreground', text: 'text-muted-foreground' },
}

function VerifyRow({ v, job, onRun }: { v: VerifyResult; job?: QualityJob; onRun: () => void }) {
  const status = job?.status === 'running' ? 'running' : v.status
  const st = VERIFY_ICON[status]
  const detail =
    status === 'running'
      ? 'rodando…'
      : status === 'never'
        ? v.note
        : [v.total ? `${v.passed}/${v.total}` : 'não completou', ms(v.durationMs), v.at ? ago(v.at) : null, v.note].filter(Boolean).join(' · ')
  return (
    <div className="flex items-center gap-3 bg-card px-4 py-2.5">
      <span className={cx('flex size-5 shrink-0 items-center justify-center rounded-full text-[13px] font-bold', st.cls)}>{st.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[13px]">{v.script}</div>
        <div className={cx('truncate text-[13px]', st.text)} title={detail}>
          {detail}
        </div>
      </div>
      <GuardBtn cap="lab:script" note="none" size="sm" variant="ghost" disabled={status === 'running' || v.note?.includes('sem script "verify"')} onClick={onRun}>
        {status === 'running' ? '⏳' : '▶ verify'}
      </GuardBtn>
    </div>
  )
}

function PromoteDialog({ suite, workId, onCancel, onConfirm }: { suite: SkillSuite; workId: string; onCancel: () => void; onConfirm: (typed: string) => void }) {
  const [typed, setTyped] = useState('')
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70" onClick={onCancel}>
      <div role="dialog" aria-label={`Promover ${suite.skill}`} className="mx-4 w-full max-w-[480px] rounded-lg border border-border bg-card p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-display text-xl font-bold">Promover {suite.skill}?</h3>
        <p className="mt-2 text-[15px] text-muted-foreground">
          O <b>último</b> ({suite.last ? pct(suite.last.passRate) : '—'}
          {suite.last?.sha && ` @${suite.last.sha}`}) vira a nova <b>base</b> (hoje {suite.base ? pct(suite.base.passRate) : '—'}) no worktree do trabalho <b>{workId}</b>. Isso só muda a
          referência de qualidade — <span className="text-bad">não publica skill, não faz seed nem deploy</span>.
        </p>
        <label className="mt-3 block text-[13px] text-muted-foreground">
          Digite <span className="font-mono text-foreground">{suite.skill}</span> para confirmar:
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="mt-1 h-11 w-full rounded border md:h-8 border-input bg-background px-2 font-mono text-[13px] outline-none focus:border-ring"
          />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <Btn onClick={onCancel}>cancelar</Btn>
          <GuardBtn cap="qualidade:promover" note="none" variant="primary" disabled={typed !== suite.skill} onClick={() => onConfirm(typed)}>
            confirmar promoção
          </GuardBtn>
        </div>
      </div>
    </div>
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

function Spark({ points, base }: { points: SuitePoint[]; base: number | null }) {
  const values = points.map((p) => p.passRate)
  const w = 96
  const h = 24
  const ref = base ?? values[0]
  const lo = Math.min(...values, ref) - 0.03
  const hi = Math.max(...values, ref) + 0.01
  const x = (i: number) => (values.length === 1 ? w / 2 : (i / (values.length - 1)) * (w - 4) + 2)
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)
  const last = values[values.length - 1]
  return (
    <svg width={w} height={h} className="overflow-visible" aria-label={`tendência: ${values.map((v) => pct(v)).join(' → ')}`}>
      <title>{points.map((p) => `${p.label}: ${pct(p.passRate)}${p.at ? ` (${ago(p.at)})` : ''}`).join('\n')}</title>
      {base != null && <line x1={0} x2={w} y1={y(base)} y2={y(base)} stroke="var(--border)" strokeDasharray="2 2" />}
      <polyline fill="none" stroke="var(--primary)" strokeWidth={1.5} points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
      <circle cx={x(values.length - 1)} cy={y(last)} r={2.5} fill={last >= ref ? 'var(--color-ok)' : 'var(--color-bad)'} />
    </svg>
  )
}
