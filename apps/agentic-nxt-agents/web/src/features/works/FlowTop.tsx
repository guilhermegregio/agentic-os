// Topo do trabalho (plano agentic-nxt-fluxo-do-trabalho), para todo trabalho: as 7 etapas
// que dizem só o que já existe (`progress`), o plano para aprovar antes de qualquer
// escrita (`workPlan`; a proposta de regras usa o mesmo cartão) e, depois do aceite, os
// worktrees e os arquivos alterados por repo + "testar com este trabalho" + validar.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { GuardBtn, useCan } from '~/components/access'
import { AskBtn } from '~/components/Assistant'
import { Badge, inputCls, Mono } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { approvePlan, publishWork, revisePlan, validateWork } from './api'
import { DeployBtn, PublishLink, useDeployStatus } from './deploy-guard'
import { originLabel } from './ProposalCard'
import type { DiffFile, Stage, WorkDetail, WorkPlan } from './types'

/** Item do "Pronto para validar" que o app cobra (mesmo id do servidor). */
export const TESTED_ID = 'tested'
const NEED_TEST = 'falta testar com este trabalho depois da última alteração'

/** Testou depois da última alteração? (o "Pronto para validar" cobra isso). */
export const testedAfterChange = (w: WorkDetail) => !!w.lastChangeAt && !!w.lastHumanTestAt && Date.parse(w.lastHumanTestAt) > Date.parse(w.lastChangeAt)

const filesChanged = (w: WorkDetail) => w.worktrees.reduce((n, t) => n + t.diff.files, 0)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

type StepState = 'done' | 'now' | 'next'
const stepState: Record<Stage['state'], StepState> = { done: 'done', current: 'now', todo: 'next' }

const dotCls: Record<StepState, string> = {
  done: 'border-ok bg-ok/20 text-ok',
  now: 'border-primary bg-primary text-primary-foreground',
  next: 'border-border text-muted-foreground',
}

/** Etapa feita diz o fato com quando; a atual diz o que acontece; a futura, o que o app cobra. */
function FlowStepper({ stages }: { stages: Stage[] }) {
  return (
    <ol className="grid gap-2 md:grid-cols-7 md:gap-3">
      {stages.map((st, i) => {
        const s = stepState[st.state]
        return (
          <li
            key={st.label}
            aria-current={s === 'now' ? 'step' : undefined}
            className={cx('grid grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-x-2.5 md:flex md:flex-col md:gap-1.5', s === 'now' && 'max-md:-mx-2 max-md:rounded-md max-md:bg-primary/10 max-md:px-2 max-md:py-1')}
          >
            <div className="flex items-center gap-2 md:w-full">
              <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold', dotCls[s])}>{s === 'done' ? '✓' : i + 1}</span>
              {i < stages.length - 1 && <span className={cx('h-px flex-1 max-md:hidden', s === 'done' ? 'bg-ok/60' : 'bg-border')} />}
            </div>
            <span className={cx('text-[15px] leading-7 md:leading-normal', s === 'now' ? 'font-semibold' : s === 'next' && 'text-muted-foreground')}>{st.label}</span>
            <div className={cx('min-w-0 break-words pt-1 text-right text-[13px] leading-snug md:pt-0 md:text-left', s === 'done' ? 'text-ok' : s === 'now' ? 'text-foreground/90' : 'text-muted-foreground')}>
              {st.text}
              {st.at && <span className="text-muted-foreground"> · {ago(st.at)}</span>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Topo inteiro: etapas + o cartão da etapa atual (o plano esperando você vem antes de tudo). */
export function FlowTop({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const p = w.progress
  const plan = w.workPlan
  const deciding = plan.status === 'proposed' || plan.status === 'revising'
  const changed = filesChanged(w) > 0
  return (
    <div className="mb-5 space-y-4">
      <section aria-label="etapas do trabalho" className="rounded-lg border border-border bg-card px-4 py-4 md:px-5">
        <FlowStepper stages={p.stages} />
      </section>
      {deciding && <PlanCard w={w} plan={plan} onChange={onChange} />}
      {p.phase === 'investigando' && <Investigating w={w} />}
      {p.phase === 'plano' && !deciding && plan.status !== 'accepted' && (
        <section className="rounded-lg border border-warn/50 bg-warn/5 p-4">
          <h2 className="text-[17px] font-semibold">{changed ? 'Falta o plano aprovado' : 'Agora: plano'}</h2>
          <p className="mt-1 text-[15px] text-foreground/90">{p.headline}</p>
        </section>
      )}
      {w.ship && <ShipNow w={w} onChange={onChange} />}
      {(plan.status === 'accepted' || w.worktrees.length > 0) && <Changes w={w} plan={plan} onChange={onChange} />}
    </div>
  )
}

function Investigating({ w }: { w: WorkDetail }) {
  const reads = w.progress.reads
  return (
    <section className="rounded-lg border border-info/40 bg-info/5 p-4">
      <h2 className="text-[17px] font-semibold">Agora: investigando — só leitura</h2>
      <p className="mt-1 text-[15px] text-foreground/90">
        O assistente está lendo o que está no ar para entender o pedido e responde na conversa. <b>Nada é alterado nesta etapa.</b> Quando entender, ele manda aqui um plano em linguagem simples para você aprovar.
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
        {reads.length ? (
          reads.map((r) => (
            <span key={r.repo} className="rounded border border-border bg-background/50 px-2 py-0.5">
              📖 {REPOS[r.repo].label} <span className="text-muted-foreground">(no ar) · {plural(r.files, 'arquivo lido', 'arquivos lidos')}</span>
            </span>
          ))
        ) : (
          <span className="text-muted-foreground">nenhum arquivo lido ainda</span>
        )}
      </div>
    </section>
  )
}

const h3 = 'mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground'

/** As cinco partes do plano: o que muda para o aluno, por quê, onde (repos e arquivos) e como testar. */
function PlanBody({ plan }: { plan: WorkPlan }) {
  const byRepo = plan.repos.map((repo) => ({ repo, why: plan.repoWhy?.[repo], files: plan.files.filter((x) => x.repo === repo) }))
  return (
    <div className="space-y-4 text-[15px]">
      <div>
        <h3 className={h3}>O que muda para o aluno</h3>
        <ul className="list-inside list-disc space-y-1">
          {plan.change.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={h3}>Por quê</h3>
        <p>{plan.why}</p>
      </div>
      <div>
        <h3 className={h3}>
          Onde ({plural(plan.repos.length, 'repo', 'repos')} · {plural(plan.files.length, 'arquivo previsto', 'arquivos previstos')})
        </h3>
        <div className="space-y-2">
          {byRepo.map((r) => (
            <div key={r.repo} className="rounded-md border border-border bg-background/40 p-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Badge tone="info">{REPOS[r.repo].label}</Badge>
                {r.why && <span className="text-muted-foreground">{r.why}</span>}
              </div>
              {r.files.length > 0 && (
                <ul className="mt-1.5 space-y-0.5">
                  {r.files.map((x) => (
                    <li key={x.path} className="flex flex-col text-[13px] md:flex-row md:gap-2">
                      <span className="truncate font-mono text-foreground/80" title={x.path}>
                        {shortPath(x.path)}
                      </span>
                      {x.note && <span className="text-muted-foreground md:ml-auto md:shrink-0">{x.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
      {plan.test.length > 0 && (
        <div>
          <h3 className={h3}>Como vai ser testado</h3>
          <ol className="list-inside list-decimal space-y-1">
            {plan.test.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

/** Proposta de regras (anexos): o conteúdo de hoje — itens antes → depois com a origem e as perguntas. */
function ProposalBody({ w }: { w: WorkDetail }) {
  const p = w.proposal
  if (!p) return null
  return (
    <div className="space-y-3 text-[15px]">
      <ol className="space-y-2">
        {p.items.map((it, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-0.5 font-mono text-[13px] text-muted-foreground">{i + 1}.</span>
            <span className="min-w-0 flex-1">
              <span className="block">{it.summary}</span>
              <span className="text-[13px] text-info">↳ {originLabel(w, it.from)}</span>
            </span>
          </li>
        ))}
      </ol>
      {p.questions.length > 0 && (
        <div className="rounded-md border border-warn/40 bg-warn/10 p-3">
          <div className="mb-1 text-[13px] font-semibold text-warn">O assistente pergunta (não inventou esses valores):</div>
          <ul className="list-inside list-disc space-y-1">
            {p.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function PlanCard({ w, plan, onChange }: { w: WorkDetail; plan: WorkPlan; onChange: (next?: WorkDetail) => void }) {
  const can = useCan()
  const [fix, setFix] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<'approve' | 'fix' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = plan.status === 'proposed'
  const proposal = plan.origin === 'proposal'
  const changed = filesChanged(w)
  // proposta de regras: aprovar = aceitar, que também exige `regras:editar`
  const approveCap = proposal && can('trabalhos:operar') ? 'regras:editar' : 'trabalhos:operar'
  const last = plan.revisions.at(-1)
  const run = async (kind: 'approve' | 'fix') => {
    setBusy(kind)
    setError(null)
    try {
      onChange(kind === 'approve' ? await approvePlan(w.id) : await revisePlan(w.id, fix))
      if (kind === 'fix') {
        setFix('')
        setAsking(false)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <section id="plano" className="rounded-lg border border-warn/50 bg-warn/5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-semibold">{open ? 'Plano para você aprovar' : 'Plano: ajuste pedido'}</h2>
          <p className="text-[13px] text-muted-foreground">
            {plan.proposedAt ? `enviado ${ago(plan.proposedAt)} · ` : ''}
            {open ? 'o assistente está parado esperando você' : 'o assistente está refazendo o plano'}
          </p>
        </div>
        <Badge tone="warn">{changed ? `🔒 já há ${plural(changed, 'arquivo alterado', 'arquivos alterados')} · nenhuma escrita nova antes do seu aceite` : '🔒 nada é alterado antes do seu aceite'}</Badge>
      </div>
      <div className="mt-4">{proposal ? <ProposalBody w={w} /> : <PlanBody plan={plan} />}</div>
      {last && (
        <div className="mt-3 rounded-md border border-border bg-background/40 p-2.5 text-[13px]">
          <span className="text-muted-foreground">ajuste pedido {ago(last.at)}:</span> {last.text}
        </div>
      )}
      <div className="mt-4 border-t border-warn/30 pt-3">
        {asking && (
          <textarea
            autoFocus
            value={fix}
            onChange={(e) => setFix(e.target.value)}
            rows={2}
            placeholder="o que ajustar: ex.: deixar o iniciante de fora; testar também a semana 4…"
            className={cx(inputCls, 'mb-2 h-auto py-2')}
          />
        )}
        <div className="flex flex-wrap items-start justify-end gap-2">
          {error && <span className="mr-auto text-[13px] text-bad">✕ {error}</span>}
          {asking ? (
            <GuardBtn cap="trabalhos:operar" disabled={!fix.trim() || busy !== null} onClick={() => void run('fix')}>
              {busy === 'fix' ? 'mandando…' : 'mandar ajuste'}
            </GuardBtn>
          ) : (
            <GuardBtn cap="trabalhos:operar" disabled={!open || busy !== null} onClick={() => setAsking(true)}>
              pedir ajuste
            </GuardBtn>
          )}
          <GuardBtn cap={approveCap} variant="primary" disabled={!open || busy !== null} onClick={() => void run('approve')}>
            {busy === 'approve' ? 'aprovando…' : '✓ aprovar o plano'}
          </GuardBtn>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">
          {open ? 'Ao aprovar, o assistente cria as cópias separadas (worktrees) dos repos do plano e começa a alterar. O que está no ar não muda.' : 'Quando o assistente mandar o plano novo, ele volta a esperar você aqui. A escrita continua travada.'}
        </p>
      </div>
    </section>
  )
}

function Changes({ w, plan, onChange }: { w: WorkDetail; plan: WorkPlan; onChange: (next?: WorkDetail) => void }) {
  const [showPlan, setShowPlan] = useState(false)
  const tested = testedAfterChange(w)
  const changed = filesChanged(w)
  const accepted = plan.status === 'accepted'
  const phase = w.progress.phase
  const title = !accepted
    ? 'Já alterado neste trabalho'
    : phase === 'alterando'
      ? 'Agora: alterando numa cópia separada'
      : phase === 'testando'
        ? 'Agora: testar com este trabalho'
        : phase === 'validando'
          ? 'Agora: sua validação'
          : 'Alterações deste trabalho'
  const openPlan = () => {
    setShowPlan(true)
    requestAnimationFrame(() => document.getElementById('plano-aprovado')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const note = (repo: string, path: string) => plan.files.find((f) => f.repo === repo && f.path === path)?.note || undefined
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <p className="text-[13px] text-muted-foreground">
            {w.lastChangeAt ? `última alteração ${ago(w.lastChangeAt)}` : 'nenhuma alteração ainda'}
            {accepted && (
              <>
                {' · '}
                <button type="button" onClick={openPlan} className="text-primary hover:underline">
                  plano aprovado {ago(plan.approvedAt ?? plan.proposedAt ?? w.updatedAt)} ↓
                </button>
              </>
            )}
          </p>
        </div>
        {changed > 0 && (
          <Link
            to={w.testLink}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 max-md:w-full max-md:justify-center"
          >
            ▶ testar com este trabalho
          </Link>
        )}
      </div>
      {!accepted && changed > 0 && (
        <p className="border-b border-border bg-warn/10 px-4 py-2 text-[13px] text-warn">Falta o plano aprovado: nenhuma escrita nova acontece até você aprovar um plano.</p>
      )}
      {changed > 0 && !tested && !w.ship && (
        <p className="border-b border-border bg-warn/10 px-4 py-2 text-[13px] text-warn">
          {w.lastHumanTestAt ? `Seu último teste (${ago(w.lastHumanTestAt)}) é de antes da última alteração.` : 'Você ainda não testou com este trabalho.'} O “Pronto para validar” só fecha com um teste seu depois da última alteração.
        </p>
      )}
      {w.worktrees.length === 0 ? (
        <p className="px-4 py-3 text-[15px] text-muted-foreground">O assistente está criando os worktrees dos repos do plano.</p>
      ) : (
        <ul className="divide-y divide-border">
          {w.worktrees.map((t) => (
            <li key={t.repo} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Badge tone="info">{REPOS[t.repo].label}</Badge>
                <Mono className="break-all">{t.branch}</Mono>
                <span className="text-muted-foreground">
                  · {plural(t.ahead, 'commit', 'commits')} sobre o no ar ({t.base})
                </span>
                <span className="ml-auto font-mono">
                  <span className="text-ok">+{t.diff.insertions}</span> <span className="text-bad">−{t.diff.deletions}</span>
                </span>
              </div>
              {t.diff.top.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {t.diff.top.map((x) => (
                    <ChangedFile key={x.path} f={x} summary={x.summary ?? note(t.repo, x.path)} />
                  ))}
                </ul>
              )}
              {t.diff.files === 0 && <p className="mt-1 text-[13px] text-muted-foreground">nenhum arquivo alterado ainda</p>}
              {t.diff.files > t.diff.top.length && t.diff.top.length > 0 && (
                <p className="mt-1 text-[13px] text-muted-foreground">+ {plural(t.diff.files - t.diff.top.length, 'outro arquivo', 'outros arquivos')}</p>
              )}
              {t.diff.files > 0 && t.diff.top.length === 0 && <p className="mt-1 text-[13px] text-muted-foreground">{plural(t.diff.files, 'arquivo alterado', 'arquivos alterados')}</p>}
            </li>
          ))}
        </ul>
      )}
      {changed > 0 && !w.ship && <ValidateBar w={w} onChange={onChange} />}
      {accepted && (
        <details id="plano-aprovado" open={showPlan} onToggle={(e) => setShowPlan(e.currentTarget.open)} className="border-t border-border px-4 py-3">
          <summary className="cursor-pointer text-[15px] text-primary">
            plano aprovado por {plan.approvedBy ?? 'você'} {ago(plan.approvedAt ?? plan.proposedAt ?? w.updatedAt)}
          </summary>
          {/* só montado aberto: fechado, o plano não entra na página */}
          {showPlan && <div className="mt-3">{plan.origin === 'proposal' ? <ProposalBody w={w} /> : <PlanBody plan={plan} />}</div>}
        </details>
      )}
    </section>
  )
}

/** Validar: só com o "Pronto para validar" fechado — senão desabilitado, com o motivo. */
function ValidateBar({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tested = w.ready.find((r) => r.id === TESTED_ID)
  const open = w.status === 'ready-to-validate'
  const missing = w.ready.find((r) => !r.done)
  const why = open ? null : tested && !tested.done ? NEED_TEST : (w.blockers?.[0] ?? (missing ? `falta: ${missing.label}` : 'o “Pronto para validar” ainda não fechou'))
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      onChange(await validateWork(w.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-start justify-end gap-2 border-t border-border px-4 py-3">
      {why && <Reason className="mr-auto">não dá para validar ainda: {why}</Reason>}
      {error && <span className="mr-auto text-[13px] text-bad">✕ {error}</span>}
      {open && (
        <AskBtn size="sm" ctx={{ product: w.product, workId: w.id }} denied="hide">
          pedir mudanças
        </AskBtn>
      )}
      <GuardBtn cap="trabalhos:operar" size="sm" variant="primary" disabled={busy || !open} title={why ?? undefined} onClick={() => void run()}>
        ✓ validar → pronto p/ produção
      </GuardBtn>
    </div>
  )
}

/** Validado: falta publicar (admin pela receita, ou o merge e o deploy por fora). */
function ShipNow({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const deploy = useDeployStatus()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const published = w.status === 'published'
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      onChange(await publishWork(w.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="rounded-lg border border-accent/40 bg-accent/5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">{published ? 'No ar' : 'Agora: pronto para produção'}</h2>
          <p className="mt-0.5 text-[15px] text-foreground/90">
            {published ? 'Está na main — é o que os alunos recebem.' : 'Validado. Falta publicar: um admin pela receita, ou o merge e o deploy por fora (o assistente não faz deploy).'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {published ? (
            <Link to={`/works/${w.id}/publicar`} className="text-[13px] text-primary hover:underline">
              ver a publicação →
            </Link>
          ) : (
            <>
              <PublishLink id={w.id} enabled={deploy?.enabled ?? false} />
              {deploy && (
                <DeployBtn enforced={deploy.enforced} size="sm" variant="ghost" disabled={busy} onClick={() => void run()}>
                  marcar como no ar (mergeado)
                </DeployBtn>
              )}
            </>
          )}
        </div>
      </div>
      {error && <p className="mt-2 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">{error}</p>}
    </section>
  )
}

function Reason({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('text-[13px] leading-snug text-muted-foreground', className)}>🔒 {children}</span>
}

const statusLabel: Record<DiffFile['status'], { label: string; cls: string }> = {
  M: { label: 'alterado', cls: 'text-warn' },
  A: { label: 'novo', cls: 'text-ok' },
  D: { label: 'removido', cls: 'text-bad' },
}

function ChangedFile({ f, summary }: { f: DiffFile; summary?: string }) {
  const s = statusLabel[f.status]
  return (
    <li className="rounded-md bg-background/40 px-2.5 py-1.5">
      <div className="flex items-center gap-2 text-[13px]">
        <span className={cx('w-16 shrink-0', s.cls)}>{s.label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-foreground/90" title={f.path}>
          {shortPath(f.path)}
        </span>
        <span className="shrink-0 font-mono">
          <span className="text-ok">+{f.insertions}</span> <span className="text-bad">−{f.deletions}</span>
        </span>
      </div>
      {summary && <div className="mt-0.5 text-[13px] text-muted-foreground md:pl-[4.5rem]">{summary}</div>}
    </li>
  )
}

/** `packages/x/src/y.ts` → `x/…/y.ts` quando o caminho é longo. */
const shortPath = (p: string) => {
  const parts = p.split('/')
  return parts.length > 3 ? `${parts[1]}/…/${parts.at(-1)}` : p
}

/** Atalho do item "Testado por você depois da última alteração" no "Pronto para validar". */
export function TestShortcut({ w }: { w: WorkDetail }) {
  return (
    <Link to={w.testLink} className="mt-0.5 block text-[13px] text-primary hover:underline">
      testar com este trabalho →
    </Link>
  )
}
