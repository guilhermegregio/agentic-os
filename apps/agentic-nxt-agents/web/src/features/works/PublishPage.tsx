import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { DenyNote, GuardBtn, RoleBadge, useAccess } from '~/components/access'
import { Badge, Btn, Card, Loading, Stepper } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { isMock } from '~/lib/http'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getPublishPlan, getWork, publishDryRun, publishEventsUrl, rollbackPublish, runPublish } from './api'
import { DeployBtn, Why } from './deploy-guard'
import { DISABLED, mockLog, openAgentsSyncWork, printable, type DryRunView, type LogEvent, type PlanView, type RecipeView, type RunView } from './publish'
import type { WorkDetail } from './types'

type Phase = 'receita' | 'dry' | 'publicando' | 'no-ar' | 'falhou' | 'desfazendo' | 'desfeito'

const PHASES = ['Receita', 'Dry-run', 'Confirmar', 'Publicando', 'Resultado'] as const

function phaseOf(run: RunView | null, dry: DryRunView | null): Phase {
  if (run?.kind === 'rollback') return run.state === 'running' ? 'desfazendo' : run.state === 'done' ? 'desfeito' : 'falhou'
  if (run?.kind === 'publish') return run.state === 'running' ? 'publicando' : run.state === 'done' ? (run.rolledBack ? 'desfeito' : 'no-ar') : 'falhou'
  return dry ? 'dry' : 'receita'
}

const stepperAt = (p: Phase, typed: boolean) => ({ receita: 1, dry: typed ? 3 : 2, publicando: 4, 'no-ar': 5, falhou: 5, desfazendo: 5, desfeito: 5 })[p]

/**
 * Log ao vivo do último run do trabalho: SSE `/api/works/:id/publish/events` (replay + vivo);
 * no mock, toca o log das receitas reais com timers.
 */
function useRunLog(id: string, onDone: (run: RunView | null) => void) {
  const [events, setEvents] = useState<LogEvent[]>([])
  const [run, setRun] = useState<RunView | null>(null)
  const es = useRef<EventSource | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const done = useRef(onDone)
  done.current = onDone
  useEffect(
    () => () => {
      es.current?.close()
      timers.current.forEach(clearTimeout)
    },
    [],
  )

  const follow = () => {
    es.current?.close()
    setEvents([])
    const src = new EventSource(publishEventsUrl(id))
    es.current = src
    src.addEventListener('run', (e) => setRun(JSON.parse((e as MessageEvent).data) as RunView))
    src.addEventListener('log', (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as LogEvent
      setEvents((xs) => (xs.some((x) => x.seq === ev.seq) ? xs : [...xs, ev]))
    })
    const finish = (r: RunView | null) => {
      src.close()
      es.current = null
      if (r) setRun(r)
      done.current(r)
    }
    src.addEventListener('done', (e) => finish(JSON.parse((e as MessageEvent).data) as RunView))
    src.addEventListener('idle', () => finish(null))
    // o servidor fecha o stream no fim; sem `done` (queda), não reconecta sozinho em loop
    src.onerror = () => {
      if (src.readyState === EventSource.CLOSED) es.current = null
    }
  }

  const play = (plan: PlanView, kind: 'publish' | 'rollback', base: Omit<RunView, 'state' | 'kind'>) => {
    setEvents([])
    const script = mockLog(plan, kind)
    setRun({ ...base, kind, state: 'running' })
    script.forEach(({ at, e }, i) =>
      timers.current.push(
        setTimeout(() => {
          setEvents((xs) => [...xs, { ...e, seq: i + 1, at: new Date().toISOString() }])
          if (i === script.length - 1) {
            const end: RunView = { ...base, kind, state: 'done', totalMs: at, rollbackAvailable: kind === 'publish' && plan.recipes.some((r) => r.hasRollback), manualUndo: kind === 'publish' ? plan.noRollback : [] }
            setRun(end)
            done.current(end)
          }
        }, at),
      ),
    )
  }

  return { events, run, follow, play, setRun }
}

export function PublishPage() {
  const { id = '' } = useParams()
  const { data: w } = useApi(() => getWork(id), [id])
  const { data: plan, error: planError, reload } = useApi(() => getPublishPlan(id), [id])
  const { can, me } = useAccess()
  const [dry, setDry] = useState<DryRunView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const log = useRunLog(id, () => reload())
  const logBox = useRef<HTMLDivElement>(null)
  useEffect(() => logBox.current?.scrollTo({ top: logBox.current.scrollHeight }), [log.events])

  // há run deste trabalho (em andamento ou o último): segue/relê o log pelo SSE
  const lastId = plan?.last?.id
  const followed = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (isMock() || !lastId || followed.current === lastId || log.run?.id === lastId) return
    followed.current = lastId
    log.follow()
  }, [lastId, log])

  if (planError) return <p className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[15px] text-bad">{planError}</p>
  if (!w || !plan) return <Loading />

  const product = PRODUCTS[w.product]
  const name = plan.productName
  const enforced = plan.enforced
  const canDry = !enforced || can('trabalhos:operar')
  const canPublish = !enforced || can('deploy')
  const run = log.run ?? plan.last
  const phase = phaseOf(run, dry)
  const running = run?.state === 'running'
  const okSteps = new Set(log.events.filter((e) => e.kind === 'ok' && e.step).map((e) => e.step!))
  const failedSteps = new Set(log.events.filter((e) => e.kind === 'fail' && e.step).map((e) => e.step!))
  if (run && !log.events.length) for (const s of run.steps) (s.state === 'ok' ? okSteps : s.state === 'failed' ? failedSteps : new Set()).add(s.key)
  const current = running ? [...log.events].reverse().find((e) => e.kind === 'cmd')?.step : undefined
  const pub = run?.kind === 'publish' ? run : plan.lastPublish
  const otherBusy = plan.busy && plan.busy.workId !== plan.workId ? plan.busy : null
  const confirmOk = typed.trim() === name

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const base = (kind: 'publish' | 'rollback'): Omit<RunView, 'state' | 'kind'> => ({
    id: `mock-${kind}`,
    workId: plan.workId,
    product: plan.product,
    by: { id: 'mock', name: me.name, role: me.role },
    startedAt: new Date().toISOString(),
    vars: { branch: plan.branch, ...(dry?.tag ? { tag: dry.tag } : {}) },
    steps: [],
    rollbackAvailable: false,
    manualUndo: [],
  })
  const dryRun = () =>
    guard(async () => {
      setDry(await publishDryRun(plan.workId))
    })
  const publish = () =>
    guard(async () => {
      if (isMock()) return log.play(plan, 'publish', base('publish'))
      const started = await runPublish(plan.workId, typed.trim())
      followed.current = started.id
      log.setRun(started)
      log.follow()
    })
  const rollback = () =>
    guard(async () => {
      if (isMock()) return log.play(plan, 'rollback', base('rollback'))
      const started = await rollbackPublish(plan.workId)
      followed.current = started.id
      log.setRun(started)
      log.follow()
    })

  const dryReason = !plan.enabled ? DISABLED : !plan.ready ? 'valide primeiro: o trabalho não está em “Pronto p/ produção”' : otherBusy ? `${otherBusy.workId} está publicando agora: espere terminar` : null
  const failed = pub?.state === 'failed' && pub.failedStep ? pub.steps.find((s) => s.key === pub.failedStep) : undefined

  return (
    <>
      <div className="mb-4">
        <Link to={`/works/${w.id}`} className="text-[13px] text-muted-foreground hover:text-foreground">
          ← {w.id}
        </Link>
        <h1 className="mt-1 font-display text-[24px] font-bold md:text-[28px]">🚀 Publicar · {w.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <Badge tone="info">
            {product.icon} {name}
          </Badge>
          {w.ship && (
            <span>
              validado por {w.ship.approvedBy} {ago(w.ship.approvedAt)}
            </span>
          )}
          <span>·</span>
          {plan.recipes.map((r) => (
            <Badge key={r.id}>{r.label}</Badge>
          ))}
        </div>
      </div>

      {!plan.enabled && (
        <div role="alert" className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-[15px]">
          <b className="text-warn">🔒 {DISABLED[0].toUpperCase() + DISABLED.slice(1)}.</b> A receita fica aqui para conferência; o merge e o deploy continuam pelo roteiro, executados por fora.
        </div>
      )}
      {!canPublish && (
        <div role="alert" className="mb-4 rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-[15px]">
          <b className="text-bad">🔒 Publicar é só para admin.</b> Seu acesso (<RoleBadge role={me.role} />) pode ver a receita{canDry ? ' e rodar o dry-run' : ''}, mas não publicar. O assistente também nunca publica — quem publica é um admin, por esta receita.
        </div>
      )}
      {!plan.ready && !run && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-[15px] text-warn">Este trabalho ainda não está em “Pronto p/ produção”: valide primeiro.</div>
      )}

      <section className="mb-5 rounded-lg border border-border bg-card px-4 py-3 md:px-5">
        <div className="max-md:hidden">
          <Stepper steps={PHASES} current={stepperAt(phase, typed.length > 0)} />
        </div>
        <div className="md:hidden">
          <div className="mb-1.5 text-[13px]">
            <b>
              {stepperAt(phase, typed.length > 0)}/{PHASES.length} · {PHASES[stepperAt(phase, typed.length > 0) - 1]}
            </b>
          </div>
          <Stepper steps={PHASES} current={stepperAt(phase, typed.length > 0)} compact />
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_520px]">
        <div className="space-y-4">
          <p className="text-[15px] text-muted-foreground">
            A receita é fixa por repo: sempre os mesmos comandos, na mesma ordem{plan.recipes.length > 1 ? ' (Agents primeiro, depois Mastra e skills, e o app por último, para o Mastra já aceitar o que o app vai oferecer)' : ''}. Quem roda é o servidor, sem shell. Se um passo falhar, a publicação para ali.
          </p>
          {plan.recipes.map((r, i) => (
            <RecipeCard key={r.id} n={i + 1} recipe={r} ok={okSteps} failed={failedSteps} running={current} />
          ))}
          {!plan.recipes.length && <Card title="Sem receita">Nenhum repo deste trabalho tem commits para publicar.</Card>}
          {!plan.enabled && w.ship && <Roteiro w={w} />}
        </div>

        <div className="space-y-4 lg:sticky lg:top-4">
          {error && <p className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">{error}</p>}

          {(phase === 'receita' || phase === 'dry') && (
            <Card title="1 · Ensaiar (dry-run)">
              <p className="text-[15px] text-muted-foreground">Mostra os comandos exatos, onde cada um roda, e confere se vão passar — sem mudar nenhum repo, servidor ou banco.</p>
              <div className="mt-3 flex flex-col gap-1">
                {enforced ? (
                  <GuardBtn cap="trabalhos:operar" variant={dry ? 'outline' : 'primary'} className="w-full" disabled={busy || !!dryReason} onClick={() => void dryRun()}>
                    {busy && !dry ? 'ensaiando…' : dry ? 'rodar dry-run de novo' : 'rodar dry-run'}
                  </GuardBtn>
                ) : (
                  <Btn variant={dry ? 'outline' : 'primary'} className="w-full" disabled={busy || !!dryReason} onClick={() => void dryRun()}>
                    {dry ? 'rodar dry-run de novo' : 'rodar dry-run'}
                  </Btn>
                )}
                {dryReason && canDry && <Why>{dryReason}</Why>}
              </div>
              {!canPublish && phase === 'receita' && (
                <div className="mt-3 border-t border-border pt-3">
                  <DeployBtn variant="primary" className="w-full">
                    🚀 publicar {name} agora
                  </DeployBtn>
                </div>
              )}
            </Card>
          )}

          {dry && phase === 'dry' && <DryRunCard dry={dry} />}

          {dry && phase === 'dry' && (
            <Card title="2 · Confirmar">
              {plan.noRollback.length > 0 && (
                <div className="mb-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[13px]">
                  <b className="text-warn">⚠ Sem rollback:</b> {plan.noRollback.join(', ')}. Se der errado, desfazer será manual.
                </div>
              )}
              <p className="text-[15px]">
                Isso coloca no ar para <b>todos os alunos de {name}</b>. Para confirmar, digite o nome do produto:
              </p>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={name}
                disabled={!canPublish || !plan.enabled}
                className="mt-2 h-11 w-full rounded-md border border-input bg-background px-3 text-[15px] outline-none focus:border-ring"
                aria-label="nome do produto para confirmar"
              />
              <div className="mt-3 flex flex-col gap-1">
                <DeployBtn enforced={enforced} variant="primary" className="h-11 w-full" disabled={busy || !confirmOk || !dry.ok || !!dryReason} onClick={() => void publish()}>
                  🚀 publicar {name} agora
                </DeployBtn>
                {canPublish && !dry.ok && <Why>o dry-run achou problema: corrija antes de publicar</Why>}
                {canPublish && dryReason && <Why>{dryReason}</Why>}
              </div>
              <Btn variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setDry(null)}>
                voltar
              </Btn>
            </Card>
          )}

          {(phase === 'no-ar' || phase === 'falhou' || phase === 'desfeito') && run && (
            <Card title={phase === 'no-ar' ? 'Resultado' : phase === 'falhou' ? (run.kind === 'rollback' ? 'O rollback falhou' : 'A publicação parou') : 'Desfeito'}>
              {phase === 'no-ar' && (
                <div className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2.5 text-[15px]">
                  <b className="text-ok">✓ {name} está no ar.</b> {w.id} passou para “No ar”.{run.totalMs ? ` Levou ${Math.max(1, Math.round(run.totalMs / 1000))} s.` : ''}
                  {plan.recipes.some((r) => r.id === 'app') && <div className="mt-1 text-[13px] text-muted-foreground">O app publica pelo GitHub Actions (Fly.io): o push foi feito, o deploy segue lá.</div>}
                </div>
              )}
              {phase === 'no-ar' && plan.syncNotice && <SyncNotice plan={plan} />}
              {phase === 'falhou' && run.kind === 'publish' && (
                <div className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5 text-[15px]">
                  <b className="text-bad">✗ Parou em “{failed?.label ?? run.failedStep}”.</b> Os passos seguintes não rodaram e {w.id} continua em “Pronto p/ produção”.
                  {failed?.why && <div className="mt-1 text-[13px]">{failed.why}</div>}
                  {failed?.output && <pre className="mt-2 max-h-48 overflow-auto rounded bg-background p-2 font-mono text-[12px] whitespace-pre-wrap text-muted-foreground">{failed.output}</pre>}
                </div>
              )}
              {phase === 'falhou' && run.kind === 'rollback' && (
                <div className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5 text-[15px]">
                  <b className="text-bad">✗ O rollback falhou.</b> Confira o log e desfaça à mão.
                </div>
              )}
              {phase === 'desfeito' && (
                <div className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2.5 text-[15px]">
                  <b className="text-warn">↶ Desfeito.</b> {w.id} está em “Pronto p/ produção”; peça a correção no trabalho antes de publicar de novo.
                </div>
              )}
              {pub && (phase === 'no-ar' || phase === 'falhou') && (
                <div className="mt-4 border-t border-border pt-3">
                  <div className="text-[15px] font-semibold">{phase === 'no-ar' ? 'Algo errado?' : 'Desfazer'}</div>
                  {pub.rollbackAvailable ? (
                    <>
                      <p className="text-[13px] text-muted-foreground">
                        Roda o rollback de cada receita que chegou a rodar, na ordem inversa{pub.vars.tag ? ` (o Mastra volta para a tag ${pub.vars.tag})` : ''}.{pub.manualUndo.length ? ` Sem rollback (manual): ${pub.manualUndo.join(', ')}.` : ''}
                      </p>
                      <DeployBtn enforced={enforced} variant="danger" className="mt-2 w-full" disabled={busy || !plan.enabled} onClick={() => void rollback()}>
                        ↶ desfazer (rollback)
                      </DeployBtn>
                    </>
                  ) : (
                    <p className="text-[13px] text-muted-foreground">{pub.manualUndo.length ? `Sem rollback roteirizado: desfazer ${pub.manualUndo.join(', ')} é manual.` : 'Nada para desfazer.'}</p>
                  )}
                </div>
              )}
            </Card>
          )}

          {(log.events.length > 0 || running) && (
            <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-[#0b0b0b]">
              <header className="flex items-center justify-between border-b border-border px-3 py-2 text-[13px]">
                <span className="font-semibold">{phase === 'publicando' ? 'publicando…' : phase === 'desfazendo' ? 'desfazendo…' : 'log'}</span>
                {running && <span className="animate-pulse text-info">● ao vivo</span>}
              </header>
              <div ref={logBox} className="max-h-[420px] overflow-y-auto p-3 font-mono text-[12px] leading-relaxed">
                {log.events.map((l) => (
                  <div
                    key={l.seq}
                    className={cx(
                      'break-all whitespace-pre-wrap',
                      l.kind === 'ok' && 'text-ok',
                      (l.kind === 'fail' || (l.kind === 'end' && l.text.startsWith('✗'))) && 'text-bad',
                      (l.kind === 'warn' || l.kind === 'start') && 'text-warn',
                      l.kind === 'end' && l.text.startsWith('✓') && 'font-semibold text-ok',
                      l.kind === 'cmd' && 'text-info',
                      (l.kind === 'out' || l.kind === 'recipe') && 'text-muted-foreground',
                    )}
                  >
                    {l.kind === 'out' ? l.text.replace(/\n$/, '') : l.text}
                  </div>
                ))}
              </div>
            </section>
          )}
          {!canPublish && <DenyNote cap="deploy" className="block text-center" />}
        </div>
      </div>
    </>
  )
}

/** Depois de publicar nxt-training-agents: as skills ainda não estão em produção. */
function SyncNotice({ plan }: { plan: PlanView }) {
  const navigate = useNavigate()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div role="note" aria-label="aviso de sincronização" className="mt-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2.5 text-[15px]">
      <b className="text-warn">⚠ Falta sincronizar.</b> {plan.syncNotice}
      {error && <div className="mt-1 text-[13px] text-bad">não deu para abrir o trabalho: {error}</div>}
      <GuardBtn
        cap="trabalhos:criar"
        variant="outline"
        className="mt-2 w-full"
        disabled={opening}
        onClick={async () => {
          setOpening(true)
          setError(null)
          try {
            const r = await openAgentsSyncWork(plan)
            navigate(`/works/${r.workId ?? r.id}`)
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
          } finally {
            setOpening(false)
          }
        }}
      >
        {opening ? 'abrindo…' : 'abrir trabalho de sincronização'}
      </GuardBtn>
    </div>
  )
}

function RecipeCard({ n, recipe, ok, failed, running }: { n: number; recipe: RecipeView; ok: Set<string>; failed: Set<string>; running?: string }) {
  return (
    <Card
      title={
        <span>
          <span className="text-muted-foreground">{n}.</span> {recipe.label} <span className="text-[13px] font-normal text-muted-foreground">· {recipe.repoLabel}</span>
        </span>
      }
      actions={<span className="text-[13px] text-muted-foreground">→ {recipe.target}</span>}
    >
      <ol className="space-y-2.5">
        {recipe.steps.map((s, i) => {
          const done = ok.has(s.key)
          const bad = failed.has(s.key)
          const now = running === s.key && !done
          return (
            <li key={s.key} className="flex gap-3">
              <span
                className={cx(
                  'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold',
                  done ? 'border-ok bg-ok/20 text-ok' : bad ? 'border-bad bg-bad/20 text-bad' : now ? 'animate-pulse border-info text-info' : 'border-border text-muted-foreground',
                )}
              >
                {done ? '✓' : bad ? '✗' : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px]">
                  {s.label} {s.prod && <Badge tone="warn">produção</Badge>}
                </div>
                <div className="mt-1 rounded bg-background px-2 py-1 font-mono text-[12px] break-all text-info">$ {printable(s.argv)}</div>
              </div>
            </li>
          )
        })}
      </ol>
      <div className="mt-3 border-t border-border pt-2 text-[13px]">
        {recipe.rollback?.length ? (
          <span className="text-muted-foreground">
            rollback: <span className="font-mono text-foreground">{recipe.rollback.map((s) => printable(s.argv)).join(' → ')}</span>
          </span>
        ) : (
          <span className="text-warn">sem rollback: se der errado, desfazer será manual</span>
        )}
        {recipe.note && <div className="mt-1 text-muted-foreground">{recipe.note}</div>}
        <div className="mt-1 text-[12px] text-muted-foreground">
          roda em <span className="font-mono">{recipe.steps[0]?.cwd}</span> (main)
        </div>
      </div>
    </Card>
  )
}

function DryRunCard({ dry }: { dry: DryRunView }) {
  return (
    <Card title={dry.ok ? 'Dry-run: tudo certo para publicar' : 'Dry-run: tem problema'}>
      <ul className="space-y-2 text-[15px]">
        {dry.checks.map((c) => (
          <li key={c.key} className="flex items-start gap-2">
            <span className={c.ok ? 'text-ok' : 'text-bad'}>{c.ok ? '✓' : '✗'}</span>
            <div className="min-w-0">
              <div>
                {c.label}
                {c.value && <span className="ml-1 font-mono text-[13px]">· {c.value}</span>}
              </div>
              {c.why && <div className="text-[13px] text-bad">{c.why}</div>}
              <div className="font-mono text-[12px] break-all text-muted-foreground">
                $ {printable(c.argv)} <span className="opacity-70">({c.cwd})</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted-foreground">Nada foi alterado: as checagens só leem. Os comandos de cada passo estão nas receitas, ao lado.</p>
    </Card>
  )
}

/** Roteiro de merge e deploy (para executar por fora, com o Publicar desligado). */
function Roteiro({ w }: { w: WorkDetail }) {
  return (
    <Card title="Roteiro de merge e deploy (por fora)">
      <ol className="list-inside list-decimal space-y-1 text-[15px]">
        {w.ship!.deploySteps.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ol>
    </Card>
  )
}
