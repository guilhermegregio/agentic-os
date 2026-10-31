import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, Dot, Loading, Mono, Stepper } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { PRODUCTS, REPOS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { closeWork, getWork, publishWork, validateWork } from './api'
import { kindMeta, placeLabel, statusMeta } from './meta'
import { SessionPanel } from './SessionPanel'
import { WORK_STEPS, type PlanTask, type WorkDetail } from './types'

const taskTone: Record<PlanTask['status'], 'ok' | 'info' | 'muted' | 'bad'> = { done: 'ok', doing: 'info', todo: 'muted', blocked: 'bad' }

export function WorkDetailPage() {
  const { id = '' } = useParams()
  const { data: w, loading, reload, setData } = useApi(() => getWork(id), [id])
  if (loading && !w) return <Loading />
  if (!w) return <Loading />
  const readyDone = w.ready.filter((r) => r.done).length

  return (
    <>
      <div className="mb-5 flex items-start justify-between gap-6">
        <div className="min-w-0">
          <Link to="/works" className="text-[13px] text-muted-foreground hover:text-foreground">
            ← Trabalhos
          </Link>
          <h1 className="mt-1 font-display text-[28px] font-bold">
            <span className="mr-2 font-mono text-[17px] text-muted-foreground">{w.id}</span>
            {w.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
            <Link to={`/products/${w.product}`}>
              <Badge tone="info">
                {PRODUCTS[w.product].icon} {PRODUCTS[w.product].name}
              </Badge>
            </Link>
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
          <div className="text-[15px] font-semibold text-bad">⛔ deploy bloqueado — só wtree</div>
          <div className="text-[13px] text-bad/80">push, seed-skills-prod, mastra/fly deploy negados</div>
        </div>
      </div>

      <StepCard w={w} onChange={(next) => (next ? setData(next) : reload())} />

      <div className="grid grid-cols-[minmax(0,1fr)_420px] gap-5">
        <div className="space-y-5">
          <Card title="O pedido">
            <blockquote className="border-l-2 border-primary pl-3 text-[15px] italic text-foreground/90">{w.ask}</blockquote>
          </Card>

          {w.ship && <ShipPlan w={w} />}

          <div className="grid grid-cols-2 gap-5">
            <Card title="O que muda (e precisa mudar junto)">
              {w.impact.length ? (
                <ul className="space-y-2">
                  {w.impact.map((x, i) => (
                    <li key={i} className="flex items-start gap-2 text-[15px]">
                      <span className={cx('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border text-xs', x.state === 'done' ? 'border-ok bg-ok/20 text-ok' : x.state === 'todo' ? 'border-warn text-warn' : 'border-border text-muted-foreground')}>
                        {x.state === 'done' ? '✓' : x.state === 'todo' ? '•' : '—'}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={x.state === 'n/a' ? 'text-muted-foreground' : undefined}>{x.label}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {placeLabel[x.place]}
                          {x.note && <span className="text-warn"> · {x.note}</span>}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-[15px] text-muted-foreground">Ainda não levantado — o plano vai listar.</span>
              )}
              {w.blockers && w.blockers.length > 0 && (
                <div className="mt-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn">
                  <b>Não vai para “Sua validação” ainda:</b>
                  <ul className="mt-1 list-inside list-disc">
                    {w.blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Link to={`/products/${w.product}?tab=perguntas`} className="mt-3 block text-[13px] text-primary hover:underline">
                ver pareamento das perguntas de {PRODUCTS[w.product].name} →
              </Link>
            </Card>

            <Card title={`Pronto para validar · ${readyDone}/${w.ready.length}`}>
              <ul className="space-y-2">
                {w.ready.map((r) => (
                  <li key={r.id} className="flex items-start gap-2 text-[15px]">
                    <span className={cx('mt-0.5 flex size-4 items-center justify-center rounded border text-xs', r.done ? 'border-ok bg-ok/20 text-ok' : 'border-border')}>{r.done ? '✓' : ''}</span>
                    <span className="flex-1">
                      {r.label}
                      {r.evidence && <span className="block text-[13px] text-muted-foreground">{r.evidence}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {w.tests && (
                <Link to={`/products/${w.product}?tab=testar`} className="mt-3 flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[13px] hover:border-primary/40">
                  <span className="text-muted-foreground">testes ({w.tests.scenarios} cenários):</span>
                  <Badge tone="ok">{w.tests.better} melhor</Badge>
                  <Badge tone="bad">{w.tests.worse} pior</Badge>
                  <Badge>{w.tests.same} igual</Badge>
                  <span className="ml-auto text-primary">comparar →</span>
                </Link>
              )}
            </Card>
          </div>

          <Technical w={w} onClosed={reload} />
        </div>

        <SessionPanel work={w} />
      </div>
    </>
  )
}

const stepHelp: Record<number, string> = {
  1: 'O assistente recebeu o pedido e está entendendo o que precisa mudar.',
  2: 'O assistente montou um plano. Leia e aprove (ou peça mudanças) no chat.',
  3: 'Alterando anamnese, preferências, Mastra, skills e scripts — numa cópia separada.',
  4: 'Gerando os cenários de teste e comparando com o que está no ar.',
  5: 'Tudo pronto do lado do assistente. Confira os testes e os treinos e valide.',
  6: 'Validado. Falta só você mergear na main e publicar (o assistente não faz deploy).',
  7: 'Está na main — é o que os alunos recebem.',
}

function StepCard({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const ask = useAsk()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<WorkDetail>) => {
    setBusy(true)
    setError(null)
    try {
      onChange(await fn())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="mb-5 rounded-lg border border-border bg-card px-5 py-4">
      <Stepper steps={WORK_STEPS} current={w.step} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px]">
          <b>Agora: {WORK_STEPS[w.step - 1]}.</b> <span className="text-muted-foreground">{stepHelp[w.step]}</span>
        </p>
        <div className="flex gap-2">
          {w.status === 'ready-to-validate' && (
            <>
              <Btn size="sm" onClick={() => ask({ product: w.product, workId: w.id })}>
                pedir mudanças
              </Btn>
              <Btn size="sm" variant="primary" disabled={busy} onClick={() => void run(() => validateWork(w.id))}>
                ✓ validar → pronto p/ produção
              </Btn>
            </>
          )}
          {w.status === 'waiting-human' && <span className="text-[13px] text-warn">↘ responda no chat ao lado</span>}
          {w.status === 'ready-to-ship' && (
            <Btn size="sm" variant="primary" disabled={busy} onClick={() => void run(() => publishWork(w.id))}>
              marcar como no ar (mergeado)
            </Btn>
          )}
        </div>
      </div>
      {error && <p className="mt-2 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">{error}</p>}
    </section>
  )
}

function ShipPlan({ w }: { w: WorkDetail }) {
  const s = w.ship!
  return (
    <section className="rounded-lg border border-accent/40 bg-accent/5 p-4">
      <h2 className="text-[15px] font-semibold text-accent">🚀 Roteiro de merge e deploy</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        Validado por {s.approvedBy} {ago(s.approvedAt)}. O assistente não executa nada disto.
      </p>
      <div className="mt-3 space-y-1.5">
        {s.merges.map((m) => (
          <div key={m.repo} className="flex items-center gap-2 font-mono text-[13px]">
            <Badge tone="info">{m.repo}</Badge>
            <span>
              cd {REPOS[m.repo].path} && git merge {m.branch}
            </span>
            <span className="text-muted-foreground"># {m.commits} commit(s)</span>
          </div>
        ))}
      </div>
      <ol className="mt-3 list-inside list-decimal space-y-1 text-[15px]">
        {s.deploySteps.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ol>
    </section>
  )
}

function Technical({ w, onClosed }: { w: WorkDetail; onClosed: () => void }) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState<string | null>(null)
  // Encerrar remove os worktrees: só com o id digitado (confirmação explícita).
  const close = async () => {
    const typed = window.prompt(`Remover os worktrees de ${w.id} (${w.worktrees.length})? A main não muda e a branch só sai se já estiver mergeada.\n\nDigite ${w.id} para confirmar:`)
    if (typed === null) return
    if (typed.trim() !== w.id) {
      setClosing('Não confirmado — nada foi removido.')
      return
    }
    try {
      const r = await closeWork(w.id, typed.trim())
      setClosing(`${r.removed.length} worktree(s) removido(s)${r.kept.length ? `; ficaram: ${r.kept.join(', ')}` : ''}.`)
      onClosed()
    } catch (e) {
      setClosing(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <section className="rounded-lg border border-border bg-card">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[15px] font-semibold">
        Detalhes técnicos <span className="text-[13px] font-normal text-muted-foreground">worktrees, diff, tasks do plano {open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-border p-4">
          <div className="text-[13px] text-muted-foreground">
            plano <span className="text-foreground">{w.plan.vault}/{w.plan.id}</span> · {w.plan.tasksDone}/{w.plan.tasksTotal} tasks
          </div>
          <ul className="space-y-1.5">
            {w.tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-[15px]">
                <Dot tone={taskTone[t.status]} pulse={t.status === 'doing'} />
                <span className="font-mono text-[13px] text-muted-foreground">{t.id}</span>
                <span className={cx('flex-1', t.status === 'done' && 'text-muted-foreground line-through')}>{t.title}</span>
                {t.gate && <Badge tone="warn">⛔ humano</Badge>}
              </li>
            ))}
          </ul>
          {w.worktrees.map((t) => (
            <div key={t.repo} className="rounded-md border border-border bg-background/40 p-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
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
              <div className="mt-1 font-mono text-[13px] text-muted-foreground">{t.path}</div>
              <div className="mt-1 text-[13px]">
                <span className="text-muted-foreground">{t.diff.files} arquivo(s)</span> <span className="font-mono text-ok">+{t.diff.insertions}</span> <span className="font-mono text-bad">−{t.diff.deletions}</span>
              </div>
              {t.diff.top.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {t.diff.top.map((f) => (
                    <li key={f.path} className="flex items-center gap-2 font-mono text-[13px]">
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
          {w.worktrees.length > 0 && (
            <div className="flex items-center gap-3 border-t border-border pt-3">
              <Btn size="sm" variant="danger" onClick={() => void close()}>
                encerrar trabalho (remover worktrees)…
              </Btn>
              {closing && <span className="text-[13px] text-muted-foreground">{closing}</span>}
            </div>
          )}
          {w.runs.length > 0 && (
            <div className="flex gap-2">
              {w.runs.map((r) => (
                <Link key={r} to={`/runs/${r}`}>
                  <Badge tone="info" className="px-2 py-1 font-mono text-[13px]">{r} →</Badge>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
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
