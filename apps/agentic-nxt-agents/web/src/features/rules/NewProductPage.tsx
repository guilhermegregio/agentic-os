// Início → "Novo produto a partir de planilha": upload → o que foi reconhecido → assistente
// (nome, slug, modalidade, família base) → resumo do trabalho `novo-produto`.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { GuardBtn } from '~/components/access'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, DropZone, Field, inputCls, Mono, PageHeader, Stepper } from '~/components/ui'
import { cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { createProductFromSheet, recognizeSheet } from './api'
import type { NewProductPlan, Recognition } from './types'

const STEPS = ['Planilha', 'O que reconhecemos', 'Dados do produto', 'Trabalho'] as const
const FAMILIES = ['nxt-lift (tiers + periodização)', 'nxt-strength-runners (força p/ corrida)', 'nxt-run (métodos + data da prova)', 'nenhuma — começar do zero']
const MODALITIES = ['Musculação', 'Musculação em casa', 'Força para corredores', 'Corrida', 'Funcional']

export function NewProductPage() {
  const [step, setStep] = useState(1)
  const [rec, setRec] = useState<Recognition | null>(null)
  const [form, setForm] = useState({ name: '', slug: '', modality: '', family: '' })
  const [plan, setPlan] = useState<NewProductPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const ask = useAsk()
  // `?exemplo=2|3|4`: abre já no passo, com a planilha de exemplo (revisão do layout)
  const [params] = useSearchParams()
  const exemplo = Number(params.get('exemplo') ?? 0)
  useEffect(() => {
    if (exemplo < 2) return
    void recognizeSheet({ name: 'nxt-kettlebell-home-v1.xlsx' }).then(async (r) => {
      setRec(r)
      setForm(r.suggested)
      if (exemplo >= 4) setPlan(await createProductFromSheet({ file: r.file, ...r.suggested }))
      setStep(Math.min(exemplo, 4))
    })
  }, [exemplo])

  return (
    <>
      <PageHeader
        title="Novo produto a partir de planilha"
        subtitle="Suba a planilha do coach. A gente reconhece tiers, exercícios, splits, periodização e perguntas, e abre um trabalho para montar o produto."
        actions={
          <Btn variant="primary" onClick={() => ask({ about: 'novo produto', draft: 'Quero criar um produto novo a partir da planilha…' })}>
            💬 pedir ajuste
          </Btn>
        }
      />
      <div className="mb-5 hidden sm:block">
        <Stepper steps={STEPS} current={step} />
      </div>
      <div className="mb-4 text-[13px] text-muted-foreground sm:hidden">
        passo {step} de {STEPS.length} · <b className="text-foreground">{STEPS[step - 1]}</b>
      </div>

      {step === 1 && (
        <Card title="1 · Planilha">
          <DropZone
            accept=".xlsx"
            hint="Abas como ② TIER LIST, ③ PARÂMETROS + TEMPO, ④ MATRIZ DE SPLIT, periodização e anamnese são reconhecidas. O resto aparece como “não reconhecida”."
            sample={{ name: 'nxt-kettlebell-home-v1.xlsx', size: 96_000 }}
            onFile={async (f) => {
              setBusy(true)
              const r = await recognizeSheet(f)
              setRec(r)
              setForm(r.suggested)
              setBusy(false)
              setStep(2)
            }}
          />
          {busy && <p className="mt-3 text-[13px] text-muted-foreground">lendo as abas…</p>}
        </Card>
      )}

      {step === 2 && rec && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Stat label="Tiers" value={String(rec.tiers.length)} detail={rec.tiers.join(' · ')} />
            <Stat label="Exercícios" value={String(rec.exercises)} detail="vão para a tier-list da skill" />
            <Stat label="Splits" value={rec.splits.map((s) => `${s.freq}×`).join(' ')} detail={rec.splits.map((s) => `${s.freq}×: ${s.variations} variações`).join(' · ')} />
            <Stat label="Periodização" value={`${rec.periodization.weeks} semanas`} detail={rec.periodization.deload ? `deload na S${rec.periodization.deload}` : 'sem deload'} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card pad={false} title={`Perguntas da anamnese · ${rec.questions.length}`}>
              <ul className="divide-y divide-border/60">
                {rec.questions.map((q) => (
                  <li key={q.title} className="px-4 py-2.5">
                    <div className="font-medium">{q.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {q.options.map((o) => (
                        <span key={o} className="rounded border border-border px-1.5 py-0.5 text-[13px] text-foreground/80">
                          {o}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
            <Card pad={false} title={`Abas · ${rec.tabs.length}`}>
              <ul className="divide-y divide-border/60">
                {rec.tabs.map((t) => (
                  <li key={t.name} className={cx('flex flex-wrap items-center gap-2 px-4 py-2', !t.kind && 'bg-warn/5')}>
                    <span className="min-w-0 flex-1 font-mono text-[13px]">{t.name}</span>
                    <span className="text-[13px] text-muted-foreground">{t.summary}</span>
                    {t.kind ? <Badge tone="ok">✓ reconhecida</Badge> : <Badge tone="warn">não reconhecida</Badge>}
                  </li>
                ))}
              </ul>
              {rec.unrecognized.length > 0 && (
                <p className="border-t border-border px-4 py-2 text-[13px] text-warn">
                  ⚠ {rec.unrecognized.length} aba(s) não reconhecida(s) ficam só como referência para o assistente — avise no pedido se tiverem regra que precisa entrar.
                </p>
              )}
            </Card>
          </div>
          <div className="flex justify-between">
            <Btn variant="ghost" onClick={() => setStep(1)}>
              ← outra planilha
            </Btn>
            <Btn variant="primary" onClick={() => setStep(3)}>
              continuar →
            </Btn>
          </div>
        </div>
      )}

      {step === 3 && rec && (
        <Card title="3 · Dados do produto">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="nome (como o aluno vê)">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
            </Field>
            <Field label="slug (endereço no app)" hint={<>vira <Mono>/plan/{form.slug || '…'}</Mono> e o nome dos repos</>}>
              <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} className={cx(inputCls, 'font-mono')} />
            </Field>
            <Field label="modalidade">
              <select value={form.modality} onChange={(e) => setForm({ ...form, modality: e.target.value })} className={inputCls}>
                {[...new Set([form.modality, ...MODALITIES])].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="família base (de onde copiar a estrutura)" hint="a família mais parecida reduz o trabalho: o gerador, o validador e as telas já existem">
              <select value={form.family} onChange={(e) => setForm({ ...form, family: e.target.value })} className={inputCls}>
                {FAMILIES.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="mt-4 flex justify-between">
            <Btn variant="ghost" onClick={() => setStep(2)}>
              ← voltar
            </Btn>
            <GuardBtn
              cap="produtos:criar"
              variant="primary"
              disabled={busy || !form.name || !form.slug}
              onClick={async () => {
                setBusy(true)
                setPlan(await createProductFromSheet({ file: rec.file, ...form }))
                setBusy(false)
                setStep(4)
              }}
            >
              {busy ? 'abrindo…' : 'ver resumo do trabalho →'}
            </GuardBtn>
          </div>
        </Card>
      )}

      {step === 4 && plan && (
        <div className="space-y-4">
          <div role="status" className="rounded-lg border border-ok/40 bg-ok/10 px-4 py-3 text-[15px] text-ok">
            ✓ Trabalho <b>{plan.workId}</b> · <Mono>{plan.kind}</Mono> aberto para “{form.name}”. Nada vai para o ar até você validar.
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card pad={false} title={`Repos tocados · ${plan.repos.length}`}>
              <ul className="divide-y divide-border/60">
                {plan.repos.map((r) => (
                  <li key={r.repo} className="px-4 py-2.5">
                    <Badge tone="info">{REPOS[r.repo].label}</Badge>
                    <div className="mt-1 text-[13px] text-foreground/90">{r.what}</div>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Passos">
              <ol className="space-y-2 text-[15px]">
                {plan.steps.map((s, i) => (
                  <li key={s} className="flex gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-[13px] font-bold">{i + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
          <Card pad={false} title={`Arquivos novos · ${plan.files.length}`}>
            <ul className="divide-y divide-border/60">
              {plan.files.map((f) => (
                <li key={f.path} className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px]">
                  <Badge tone="info">{f.repo === 'vault' ? 'vault' : REPOS[f.repo].label}</Badge>
                  <Mono className="break-all bg-transparent px-0 text-xs">{f.path}</Mono>
                  <span className="text-muted-foreground">— {f.what}</span>
                </li>
              ))}
            </ul>
          </Card>
          <div className="flex justify-end">
            <Link to={`/works/${plan.workId}`}>
              <Btn variant="primary">acompanhar o trabalho →</Btn>
            </Link>
          </div>
        </div>
      )}
    </>
  )
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-[13px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 font-display text-2xl font-bold">{value}</div>
      <div className="mt-1 text-[13px] text-muted-foreground">{detail}</div>
      <div className="mt-2 text-[13px] text-ok">✓ reconhecido</div>
    </div>
  )
}
