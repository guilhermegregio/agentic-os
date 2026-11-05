// Topo do trabalho no fluxo novo (protótipo do plano agentic-nxt-fluxo-do-trabalho):
// etapas que dizem só o que já existe, o plano para aprovar antes de qualquer escrita e,
// depois do aceite, os worktrees e os arquivos alterados por repo + "testar com este
// trabalho". Só aparece quando o detalhe traz `flow` (hoje, só no mock).
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { GuardBtn } from '~/components/access'
import { Badge, inputCls, Mono } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { approvePlan, revisePlan } from './api'
import type { DiffFile, WorkDetail, WorkPlanDoc } from './types'

type StepState = 'done' | 'now' | 'next'
type FlowStep = { title: string; state: StepState; fact: ReactNode }

export const testLink = (w: WorkDetail) => `/products/${w.product}?tab=testar&work=${w.id}`

/** Testou depois da última alteração? (o "Pronto para validar" cobra isso). */
export const testedAfterChange = (w: WorkDetail) => {
  const f = w.flow
  return !!f?.lastTestAt && (!f.lastChangeAt || f.lastTestAt > f.lastChangeAt)
}

const filesChanged = (w: WorkDetail) => w.worktrees.reduce((n, t) => n + t.diff.files, 0)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Cada etapa diz o que já existe; a que ainda não começou diz o que o app cobra para abrir. */
function flowSteps(w: WorkDetail): FlowStep[] {
  const f = w.flow!
  const plan = f.plan
  const approved = plan?.status === 'approved'
  const read = (f.reads ?? []).reduce((n, r) => n + r.files, 0)
  const changed = filesChanged(w)
  const tested = testedAfterChange(w)
  return [
    {
      title: 'Investigar',
      state: f.phase === 'investigando' ? 'now' : 'done',
      fact: read ? `${plural(read, 'arquivo lido', 'arquivos lidos')} nas mains · nada alterado` : f.phase === 'investigando' ? 'lendo as mains · nada alterado' : 'leu as mains · nada alterado',
    },
    {
      title: 'Plano',
      state: !plan ? 'next' : approved ? 'done' : 'now',
      fact: !plan
        ? 'ele manda aqui para você aprovar'
        : plan.status === 'approved'
          ? `aprovado por ${plan.approvedBy ?? 'você'} ${ago(plan.approvedAt ?? plan.sentAt)}`
          : plan.status === 'revising'
            ? 'você pediu ajuste · ele está refazendo'
            : `enviado ${ago(plan.sentAt)} · esperando você`,
    },
    {
      title: 'Alterando',
      state: !approved ? 'next' : changed ? 'done' : 'now',
      fact: !approved
        ? 'travado até você aprovar o plano'
        : w.worktrees.length
          ? `${plural(w.worktrees.length, 'worktree criado', 'worktrees criados')} · ${plural(changed, 'arquivo alterado', 'arquivos alterados')}`
          : 'criando os worktrees…',
    },
    {
      title: 'Testar',
      state: !changed ? 'next' : tested ? 'done' : 'now',
      fact: !changed
        ? 'cobra um teste seu depois da última alteração'
        : tested
          ? `testado por você ${ago(f.lastTestAt!)}, depois da última alteração`
          : f.lastTestAt
            ? `seu último teste (${ago(f.lastTestAt)}) é de antes da última alteração`
            : 'você ainda não testou com este trabalho',
    },
    {
      title: 'Sua validação',
      state: 'next',
      fact: 'abre quando o “Pronto para validar” fechar',
    },
  ]
}

const dotCls: Record<StepState, string> = {
  done: 'border-ok bg-ok/20 text-ok',
  now: 'border-primary bg-primary text-primary-foreground',
  next: 'border-border text-muted-foreground',
}

function FlowStepper({ steps }: { steps: FlowStep[] }) {
  return (
    <ol className="grid gap-2 md:grid-cols-5 md:gap-3">
      {steps.map((s, i) => (
        <li key={s.title} className={cx('flex items-start gap-2.5 md:flex-col md:gap-1.5', s.state === 'now' && 'max-md:-mx-2 max-md:rounded-md max-md:bg-primary/10 max-md:px-2 max-md:py-1')}>
          <div className="flex items-center gap-2 md:w-full">
            <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold', dotCls[s.state])}>{s.state === 'done' ? '✓' : i + 1}</span>
            <span className={cx('text-[15px] md:hidden', s.state === 'now' ? 'font-semibold' : s.state === 'next' && 'text-muted-foreground')}>{s.title}</span>
            {i < steps.length - 1 && <span className={cx('h-px flex-1 max-md:hidden', s.state === 'done' ? 'bg-ok/60' : 'bg-border')} />}
          </div>
          <div className="min-w-0 max-md:ml-auto max-md:max-w-[58%] max-md:text-right">
            <div className={cx('text-[15px] max-md:hidden', s.state === 'now' ? 'font-semibold' : s.state === 'next' && 'text-muted-foreground')}>{s.title}</div>
            <div className={cx('text-[13px] leading-snug', s.state === 'done' ? 'text-ok' : s.state === 'now' ? 'text-foreground/90' : 'text-muted-foreground')}>{s.fact}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Topo inteiro: etapas + o cartão da etapa atual. */
export function FlowTop({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const f = w.flow!
  return (
    <div className="mb-5 space-y-4">
      <section className="rounded-lg border border-border bg-card px-4 py-4 md:px-5">
        <FlowStepper steps={flowSteps(w)} />
      </section>
      {f.phase === 'investigando' && <Investigating w={w} />}
      {f.plan && f.plan.status !== 'approved' && <PlanCard w={w} plan={f.plan} onChange={onChange} />}
      {f.plan?.status === 'approved' && <Changes w={w} plan={f.plan} />}
    </div>
  )
}

function Investigating({ w }: { w: WorkDetail }) {
  const reads = w.flow?.reads ?? []
  return (
    <section className="rounded-lg border border-info/40 bg-info/5 p-4">
      <h2 className="text-[17px] font-semibold">Agora: investigando — só leitura</h2>
      <p className="mt-1 text-[15px] text-foreground/90">
        O assistente está lendo o que está no ar para entender o pedido e responde na conversa. <b>Nada é alterado nesta etapa.</b> Quando entender, ele manda aqui um plano em linguagem simples para você aprovar.
      </p>
      {reads.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
          {reads.map((r) => (
            <span key={r.repo} className="rounded border border-border bg-background/50 px-2 py-0.5">
              📖 {REPOS[r.repo].label} <span className="text-muted-foreground">(no ar) · {plural(r.files, 'arquivo', 'arquivos')}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

function PlanBody({ plan }: { plan: WorkPlanDoc }) {
  const byRepo = plan.repos.map((r) => ({ ...r, files: plan.files.filter((x) => x.repo === r.repo) }))
  return (
    <div className="space-y-4 text-[15px]">
      <div>
        <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">O que muda para o aluno</h3>
        <ul className="list-inside list-disc space-y-1">
          {plan.forStudent.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Por quê</h3>
        <p>{plan.why}</p>
      </div>
      <div>
        <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Onde ({plural(plan.repos.length, 'repo', 'repos')} · {plural(plan.files.length, 'arquivo previsto', 'arquivos previstos')})</h3>
        <div className="space-y-2">
          {byRepo.map((r) => (
            <div key={r.repo} className="rounded-md border border-border bg-background/40 p-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Badge tone="info">{REPOS[r.repo].label}</Badge>
                <span className="text-muted-foreground">{r.why}</span>
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {r.files.map((x) => (
                  <li key={x.path} className="flex flex-col text-[13px] md:flex-row md:gap-2">
                    <span className="truncate font-mono text-foreground/80" title={x.path}>
                      {shortPath(x.path)}
                    </span>
                    <span className="text-muted-foreground md:ml-auto md:shrink-0">{x.what}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">Como vai ser testado</h3>
        <ol className="list-inside list-decimal space-y-1">
          {plan.howToTest.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function PlanCard({ w, plan, onChange }: { w: WorkDetail; plan: WorkPlanDoc; onChange: (next?: WorkDetail) => void }) {
  const [fix, setFix] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<'approve' | 'fix' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = plan.status === 'proposed'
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
            enviado {ago(plan.sentAt)} · {open ? 'o assistente está parado esperando você' : 'o assistente está refazendo o plano'}
          </p>
        </div>
        <Badge tone="warn">🔒 nada é alterado antes do seu aceite</Badge>
      </div>
      <div className="mt-4">
        <PlanBody plan={plan} />
      </div>
      {plan.revisions.length > 0 && (
        <div className="mt-3 rounded-md border border-border bg-background/40 p-2.5 text-[13px]">
          <span className="text-muted-foreground">você pediu:</span> {plan.revisions.at(-1)!.text}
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
        <div className="flex flex-wrap items-center justify-end gap-2">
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
          <GuardBtn cap="trabalhos:operar" variant="primary" disabled={!open || busy !== null} onClick={() => void run('approve')}>
            {busy === 'approve' ? 'aprovando…' : '✓ aprovar o plano'}
          </GuardBtn>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">Ao aprovar, o assistente cria as cópias separadas (worktrees) dos repos acima e começa a alterar. O que está no ar não muda.</p>
      </div>
    </section>
  )
}

function Changes({ w, plan }: { w: WorkDetail; plan: WorkPlanDoc }) {
  const f = w.flow!
  const tested = testedAfterChange(w)
  const changed = filesChanged(w)
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-[17px] font-semibold">{changed > 0 && !tested ? 'Agora: testar com este trabalho' : 'Agora: alterando numa cópia separada'}</h2>
          <p className="text-[13px] text-muted-foreground">
            {f.lastChangeAt ? `última alteração ${ago(f.lastChangeAt)}` : 'nenhuma alteração ainda'} ·{' '}
            <a href="#plano-aprovado" className="text-primary hover:underline">
              plano aprovado {ago(plan.approvedAt ?? plan.sentAt)} ↓
            </a>
          </p>
        </div>
        {changed > 0 && (
          <Link
            to={testLink(w)}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 max-md:w-full max-md:justify-center"
          >
            ▶ testar com este trabalho
          </Link>
        )}
      </div>
      {changed > 0 && !tested && (
        <p className="border-b border-border bg-warn/10 px-4 py-2 text-[13px] text-warn">
          {f.lastTestAt ? `Seu último teste (${ago(f.lastTestAt)}) é de antes da última alteração.` : 'Você ainda não testou com este trabalho.'} O “Pronto para validar” só fecha com um teste seu depois da última alteração.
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
                <Mono className="max-md:break-all">{t.branch}</Mono>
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
                    <ChangedFile key={x.path} f={x} />
                  ))}
                </ul>
              )}
              {t.diff.files > t.diff.top.length && <p className="mt-1 text-[13px] text-muted-foreground">+ {plural(t.diff.files - t.diff.top.length, 'outro arquivo', 'outros arquivos')}</p>}
            </li>
          ))}
        </ul>
      )}
      <details id="plano-aprovado" className="border-t border-border px-4 py-3">
        <summary className="cursor-pointer text-[15px] text-primary">
          plano aprovado por {plan.approvedBy ?? 'você'} {ago(plan.approvedAt ?? plan.sentAt)}
        </summary>
        <div className="mt-3">
          <PlanBody plan={plan} />
        </div>
      </details>
    </section>
  )
}

const statusLabel: Record<DiffFile['status'], { label: string; cls: string }> = {
  M: { label: 'alterado', cls: 'text-warn' },
  A: { label: 'novo', cls: 'text-ok' },
  D: { label: 'removido', cls: 'text-bad' },
}

function ChangedFile({ f }: { f: DiffFile }) {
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
      {f.summary && <div className="mt-0.5 text-[13px] text-muted-foreground md:pl-[4.5rem]">{f.summary}</div>}
    </li>
  )
}

/** `packages/x/src/y.ts` → `x/…/y.ts` quando o caminho é longo. */
const shortPath = (p: string) => {
  const parts = p.split('/')
  return parts.length > 3 ? `${parts[1]}/…/${parts.at(-1)}` : p
}

/** Atalho do item "testado por você depois da última alteração" no "Pronto para validar". */
export function TestShortcut({ w }: { w: WorkDetail }) {
  return (
    <Link to={testLink(w)} className="mt-0.5 block text-[13px] text-primary hover:underline">
      testar com este trabalho →
    </Link>
  )
}
