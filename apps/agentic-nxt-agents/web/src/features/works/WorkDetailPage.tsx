import { Link, useParams } from 'react-router'
import { Badge, Btn, Card, Dot, Loading, Mono } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getWork } from './api'
import { kindMeta, statusMeta } from './meta'
import { SessionPanel } from './SessionPanel'
import type { PlanTask } from './types'

const taskTone: Record<PlanTask['status'], 'ok' | 'info' | 'muted' | 'bad'> = { done: 'ok', doing: 'info', todo: 'muted', blocked: 'bad' }

export function WorkDetailPage() {
  const { id = '' } = useParams()
  const { data: w, loading } = useApi(() => getWork(id), [id])
  if (loading || !w) return <Loading />
  const readyDone = w.ready.filter((r) => r.done).length

  return (
    <>
      <div className="mb-5 flex items-start justify-between gap-6">
        <div className="min-w-0">
          <Link to="/works" className="text-xs text-muted-foreground hover:text-foreground">
            ← Trabalhos
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold">
            <span className="mr-2 font-mono text-base text-muted-foreground">{w.id}</span>
            {w.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <Badge tone={kindMeta[w.kind].tone}>{kindMeta[w.kind].label}</Badge>
            <span className="inline-flex items-center gap-1.5">
              <Dot tone={statusMeta[w.status].tone} pulse={statusMeta[w.status].pulse} /> {statusMeta[w.status].label}
            </span>
            <span className="text-muted-foreground">·</span>
            <Mono>{w.branch}</Mono>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">
              plano <span className="text-foreground">{w.plan.vault}/{w.plan.id}</span>
            </span>
            <span className="text-muted-foreground">· {ago(w.updatedAt)}</span>
          </div>
        </div>
        <div className="sticky top-4 shrink-0 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-right">
          <div className="text-sm font-semibold text-bad">⛔ deploy bloqueado — só wtree</div>
          <div className="text-[11px] text-bad/80">push, seed-skills-prod, mastra/fly deploy negados</div>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_420px] gap-5">
        <div className="space-y-5">
          <Card title="Worktrees" actions={<Btn size="sm">abrir no editor</Btn>}>
            <div className="space-y-3">
              {w.worktrees.map((t) => (
                <div key={t.repo} className="rounded-md border border-border bg-background/40 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone="info">{t.repo}</Badge>
                    <span className="font-medium">{REPOS[t.repo].label}</span>
                    <Mono>{t.branch}</Mono>
                    <span className="text-muted-foreground">base {t.base}</span>
                    <span className="ml-auto flex items-center gap-3 font-mono">
                      <span className="text-ok">↑{t.ahead}</span>
                      <span className={t.behind > 10 ? 'text-bad' : 'text-muted-foreground'}>↓{t.behind}</span>
                      {t.dirty > 0 && <span className="text-warn">●{t.dirty} sujo(s)</span>}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-muted-foreground">{t.path}</div>
                  <div className="mt-2 text-xs">
                    <span className="text-muted-foreground">{t.diff.files} arquivo(s)</span>{' '}
                    <span className="font-mono text-ok">+{t.diff.insertions}</span>{' '}
                    <span className="font-mono text-bad">−{t.diff.deletions}</span>
                  </div>
                  {t.diff.top.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {t.diff.top.map((f) => (
                        <li key={f.path} className="flex items-center gap-2 font-mono text-[11px]">
                          <span className={cx('w-3', f.status === 'A' ? 'text-ok' : f.status === 'D' ? 'text-bad' : 'text-warn')}>{f.status}</span>
                          <span className="flex-1 truncate text-foreground/90">{f.path}</span>
                          <span className="text-ok">+{f.insertions}</span>
                          <span className="w-8 text-right text-bad">−{f.deletions}</span>
                          <DiffBar add={f.insertions} del={f.deletions} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-5">
            <Card title={`Tasks do plano · ${w.plan.tasksDone}/${w.plan.tasksTotal}`}>
              <ul className="space-y-2">
                {w.tasks.map((t) => (
                  <li key={t.id} className="flex items-start gap-2 text-sm">
                    <span className="mt-1.5">
                      <Dot tone={taskTone[t.status]} pulse={t.status === 'doing'} />
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">{t.id}</span>
                    <span className={cx('flex-1', t.status === 'done' && 'text-muted-foreground line-through')}>{t.title}</span>
                    {t.gate && <Badge tone="warn">⛔ humano</Badge>}
                  </li>
                ))}
              </ul>
            </Card>

            <Card
              title={`Pronto para validar · ${readyDone}/${w.ready.length}`}
              actions={
                <Btn size="sm" variant="primary" disabled={readyDone < w.ready.length}>
                  marcar ready-to-validate
                </Btn>
              }
            >
              <ul className="space-y-2">
                {w.ready.map((r) => (
                  <li key={r.id} className="flex items-start gap-2 text-sm">
                    <span className={cx('mt-0.5 flex size-4 items-center justify-center rounded border text-[10px]', r.done ? 'border-ok bg-ok/20 text-ok' : 'border-border')}>
                      {r.done ? '✓' : ''}
                    </span>
                    <span className="flex-1">
                      {r.label}
                      {r.evidence && <span className="block text-[11px] text-muted-foreground">{r.evidence}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {w.runs.length > 0 && (
            <Card title="Runs deste trabalho" actions={<Link to="/lab"><Btn size="sm">gerar no Lab</Btn></Link>}>
              <div className="flex gap-2">
                {w.runs.map((r) => (
                  <Link key={r} to={`/runs/${r}`}>
                    <Badge tone="info" className="px-2 py-1 font-mono text-xs">{r} →</Badge>
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>

        <SessionPanel work={w} />
      </div>
    </>
  )
}

function DiffBar({ add, del }: { add: number; del: number }) {
  const total = add + del || 1
  const n = 5
  const a = Math.round((add / total) * n)
  return (
    <span className="flex gap-px">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={cx('size-1.5', i < a ? 'bg-ok' : 'bg-bad')} />
      ))}
    </span>
  )
}
