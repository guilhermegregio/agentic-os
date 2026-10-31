// Início → "novo produto": o produto nasce de um prompt, de anexos ou dos dois.
//
// 1. Pedido: texto e anexos opcionais → rascunho (`POST /api/products/drafts`), sem
//    worktree e fora das listas;
// 2. O que o assistente reconheceu e não reconheceu em cada anexo;
// 3. Dados do produto que o assistente pede: nome, slug, modalidade e família base;
// 4. Revisão das regras propostas (tiers, exercícios, splits, fases e restrições), com as
//    lacunas em — e a pergunta → "pedir correções" ou "aceitar e abrir trabalho"
//    (trabalho `novo-produto` com worktrees nos 3 repos e a fonte única).
//
// `?draft=<id>&passo=2|3|4` reabre o rascunho no passo (e serve para revisar o layout no mock).
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { GuardBtn, useCan } from '~/components/access'
import { AttachmentPicker, KIND_ICON, fmtSize, useAttachments } from '~/components/AssistantAttachments'
import { Badge, Btn, Card, Empty, Field, inputCls, Loading, Mono, PageHeader, Stepper } from '~/components/ui'
import { cx } from '~/lib/format'
import { acceptDraft, createDraft, getDraft, reviseDraft, type DraftInfo } from './api'
import { BASE_FAMILIES, type DraftView, type ProductRulesDraft, type RulesGap } from './types'

const STEPS = ['Pedido', 'O que reconhecemos', 'Dados do produto', 'Revisar regras'] as const
const MODALITIES = ['Musculação', 'Musculação em casa', 'Força para corredores', 'Corrida', 'Funcional']
const DASH = '—'
const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export function NewProductPage() {
  const [params, setParams] = useSearchParams()
  const draftId = params.get('draft')
  const step = draftId ? Math.min(Math.max(Number(params.get('passo') ?? 2), 2), 4) : 1
  const go = (id: string, passo: number) => setParams({ draft: id, passo: String(passo) })
  const [draft, setDraft] = useState<DraftView | null>(null)
  // nome, slug, modalidade e família base: o que o rascunho trouxe + o que você preencheu
  const [info, setInfo] = useState<DraftInfo | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (draft && !info) setInfo({ name: draft.name, slug: draft.slug, modality: draft.modality, baseFamily: draft.baseFamily })
  }, [draft, info])

  // rascunho: carrega e acompanha enquanto o assistente lê ou corrige
  useEffect(() => {
    if (!draftId) return setDraft(null)
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () =>
      getDraft(draftId).then(
        (d) => {
          if (!alive) return
          setDraft(d)
          if (d.state === 'reading' || d.state === 'revising' || d.session === 'streaming') timer = setTimeout(load, 3000)
        },
        () => alive && (timer = setTimeout(load, 5000)),
      )
    void load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [draftId, tick])

  return (
    <>
      <PageHeader title="Novo produto" subtitle="Descreva o produto, anexe o material do coach (planilha, PDF, foto) ou os dois. O assistente propõe as regras; quem decide é você." />
      <div className="mb-5 hidden sm:block">
        <Stepper steps={STEPS} current={step} />
      </div>
      <div className="mb-4 text-[13px] text-muted-foreground sm:hidden">
        passo {step} de {STEPS.length} · <b className="text-foreground">{STEPS[step - 1]}</b>
      </div>

      {step === 1 && <AskStep onCreated={(id) => go(id, 2)} />}
      {step > 1 && !draft && <Loading />}
      {step === 2 && draft && <RecognizedStep d={draft} onNext={() => go(draft.id, 3)} />}
      {step === 3 && draft && info && (
        <InfoStep
          initial={info}
          onBack={() => go(draft.id, 2)}
          onNext={(next) => {
            setInfo(next)
            go(draft.id, 4)
          }}
        />
      )}
      {step === 4 && draft && info && (
        <ReviewStep
          d={draft}
          info={info}
          onChange={(next) => {
            setDraft(next)
            setTick((t) => t + 1)
          }}
          onBack={() => go(draft.id, 3)}
        />
      )}
    </>
  )
}

// --- 1 · pedido ---------------------------------------------------------------------

function AskStep({ onCreated }: { onCreated: (id: string) => void }) {
  const [text, setText] = useState('')
  const files = useAttachments()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const empty = !text.trim() && !files.ids.length
  return (
    <Card title="1 · Pedido">
      <Field label="descreva o produto (como falaria com o time)">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          placeholder="Ex.: treino de kettlebell para fazer em casa, 2 a 4 vezes por semana, 3 níveis de complexidade, ciclo de 4 semanas com deload…"
          className={cx(inputCls, 'h-auto py-2')}
        />
      </Field>
      <AttachmentPicker
        state={files}
        className="mt-4"
        hint="Anexos são opcionais. O assistente mostra o que reconheceu em cada um e o que não reconheceu; o que faltar vira pergunta, nunca suposição."
      />
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {error && <span className="mr-auto text-[13px] text-bad">✕ {error}</span>}
        {empty && <span className="mr-auto text-[13px] text-muted-foreground">escreva o pedido ou anexe um arquivo</span>}
        <GuardBtn
          cap="produtos:criar"
          variant="primary"
          disabled={empty || busy || files.uploading}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              const names = files.items.filter((x) => x.state === 'ok').map((x) => x.name)
              const r = await createDraft({ text: text.trim(), attachments: files.ids }, names)
              files.clear()
              onCreated(r.draftId)
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'abrindo…' : 'começar com o assistente →'}
        </GuardBtn>
      </div>
      <p className="mt-3 text-[13px] text-muted-foreground">Isto ainda não abre trabalho: é um rascunho, sem cópia (worktree) de nenhum repo. O trabalho só abre quando você aceitar as regras.</p>
    </Card>
  )
}

// --- 2 · reconhecido ---------------------------------------------------------------------

function Talk({ d }: { d: DraftView }) {
  const msgs = d.messages.filter((m) => m.role === 'operator' || m.role === 'user').slice(-4)
  return (
    <Card title="O assistente diz" actions={d.state === 'reading' || d.state === 'revising' ? <Badge tone="info">lendo…</Badge> : undefined}>
      {msgs.length ? (
        <ul className="space-y-2">
          {msgs.map((m) => (
            <li key={m.id} className={cx('rounded-md border px-3 py-2 text-[15px]', m.role === 'user' ? 'ml-6 border-primary/30 bg-primary/10' : 'mr-6 border-border bg-secondary')}>
              {m.text}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>O assistente está lendo o pedido{d.attachments.length ? ' e os anexos' : ''}…</Empty>
      )}
    </Card>
  )
}

function RecognizedStep({ d, onNext }: { d: DraftView; onNext: () => void }) {
  return (
    <div className="space-y-4">
      <Card title="Seu pedido">
        <blockquote className="border-l-2 border-primary pl-3 text-[15px] italic text-foreground/90">{d.text || '(só anexos)'}</blockquote>
      </Card>
      {d.attachments.length === 0 ? (
        <div role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-[15px] text-muted-foreground">
          Sem anexos: o assistente segue só com o texto do pedido.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {d.attachments.map((a) => {
            const r = d.recognized.find((x) => x.name === a.name)
            return (
              <Card
                key={a.n}
                pad={false}
                title={
                  <span className="flex min-w-0 items-center gap-2">
                    <span>{KIND_ICON[a.kind]}</span>
                    <span className="truncate">{a.name}</span>
                  </span>
                }
                actions={<span className="text-[13px] text-muted-foreground">{fmtSize(a.size)}</span>}
              >
                {!r ? (
                  <p className="px-4 py-3 text-[13px] text-muted-foreground">o assistente ainda está lendo este anexo…</p>
                ) : (
                  <div className="divide-y divide-border/60">
                    <div className="px-4 py-2.5">
                      <div className="mb-1 text-[13px] uppercase tracking-wider text-ok">✓ reconhecido · {r.recognized.length}</div>
                      {r.recognized.length ? (
                        <ul className="list-inside list-disc space-y-0.5 text-[15px]">
                          {r.recognized.map((x) => (
                            <li key={x}>{x}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-[13px] text-muted-foreground">{DASH} nada</span>
                      )}
                    </div>
                    <div className={cx('px-4 py-2.5', r.unrecognized.length > 0 && 'bg-warn/5')}>
                      <div className="mb-1 text-[13px] uppercase tracking-wider text-warn">⚠ não reconhecido · {r.unrecognized.length}</div>
                      {r.unrecognized.length ? (
                        <ul className="list-inside list-disc space-y-0.5 text-[15px] text-foreground/90">
                          {r.unrecognized.map((x) => (
                            <li key={x}>{x}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-[13px] text-muted-foreground">{DASH} nada</span>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
      <Talk d={d} />
      <div className="flex justify-end">
        <Btn variant="primary" onClick={onNext}>
          continuar →
        </Btn>
      </div>
    </div>
  )
}

// --- 3 · dados do produto ------------------------------------------------------------------

function InfoStep({ initial, onBack, onNext }: { initial: DraftInfo; onBack: () => void; onNext: (info: DraftInfo) => void }) {
  const [form, setForm] = useState<DraftInfo>({ name: initial.name ?? '', slug: initial.slug ?? '', modality: initial.modality ?? '', baseFamily: initial.baseFamily })
  const missing = [!form.name && 'nome', !form.slug && 'slug', !form.modality && 'modalidade', !form.baseFamily && 'família base'].filter(Boolean)
  return (
    <Card title="3 · Dados do produto">
      <p className="mb-4 rounded-md border border-info/30 bg-info/10 px-3 py-2 text-[15px] text-info">💬 O assistente precisa de: nome, slug, modalidade e família base.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="nome (como o aluno vê)">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, slug: form.slug || slugify(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="slug (endereço no app)" hint={<>vira <Mono>/plan/{form.slug || '…'}</Mono> e o nome da fonte única</>}>
          <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} className={cx(inputCls, 'font-mono')} />
        </Field>
        <Field label="modalidade">
          <select value={form.modality} onChange={(e) => setForm({ ...form, modality: e.target.value })} className={inputCls}>
            <option value="">{DASH} escolha</option>
            {[...new Set([...(form.modality ? [form.modality] : []), ...MODALITIES])].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="família base (de onde copiar a estrutura)" hint="a família mais parecida reduz o trabalho: o gerador, o validador e as telas já existem">
          <select value={form.baseFamily ?? ''} onChange={(e) => setForm({ ...form, baseFamily: (e.target.value || undefined) as DraftInfo['baseFamily'] })} className={inputCls}>
            <option value="">{DASH} escolha</option>
            {BASE_FAMILIES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Btn variant="ghost" onClick={onBack}>
          ← voltar
        </Btn>
        {missing.length > 0 && <span className="text-[13px] text-warn">falta: {missing.join(', ')}</span>}
        <Btn variant="primary" disabled={missing.length > 0} onClick={() => onNext(form)}>
          revisar as regras →
        </Btn>
      </div>
    </Card>
  )
}

// --- 4 · revisar as regras ----------------------------------------------------------------

const gapsOf = (gaps: RulesGap[], prefix: string) => gaps.filter((g) => g.field === prefix || g.field.startsWith(`${prefix}.`) || g.field.startsWith(`${prefix}[`))

function Gaps({ gaps }: { gaps: RulesGap[] }) {
  if (!gaps.length) return null
  return (
    <ul className="space-y-1 border-t border-border bg-warn/5 px-4 py-2.5 text-[13px]">
      {gaps.map((g) => (
        <li key={g.field + g.question} className="flex gap-2">
          <span className="font-bold text-warn">{DASH}</span>
          <span>
            <Mono className="bg-transparent px-0 text-xs text-muted-foreground">{g.field}</Mono> <span className="text-warn">{g.question}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function Section({ title, gaps, children, empty }: { title: string; gaps: RulesGap[]; children: ReactNode; empty: boolean }) {
  return (
    <Card pad={false} className="min-w-0" title={title} actions={gaps.length ? <Badge tone="warn">{gaps.length} lacuna(s)</Badge> : undefined}>
      {empty ? (
        <p className="px-4 py-3 text-[15px]">
          <span className="font-bold text-warn">{DASH}</span> <span className="text-muted-foreground">não está no pedido nem nos anexos</span>
        </p>
      ) : (
        <div className="overflow-x-auto">{children}</div>
      )}
      <Gaps gaps={gaps} />
    </Card>
  )
}

const th = 'px-3 py-2 text-left text-[13px] font-medium text-muted-foreground'
const td = 'px-3 py-2 align-top'
const cell = (v: string | number | undefined) => (v === undefined || v === '' ? <span className="text-warn">{DASH}</span> : v)

export function RulesReview({ rules, gaps }: { rules: ProductRulesDraft; gaps: RulesGap[] }) {
  const tiers = rules.tiers ?? []
  const exercises = rules.exercises ?? []
  const splits = rules.splits ?? []
  const phases = rules.phases ?? []
  const period = rules.periodization ?? []
  const c = rules.constraints ?? {}
  const tierIds = tiers.length ? tiers.map((t) => t.tier) : [...new Set(period.flatMap((w) => Object.keys(w.byTier)))]
  const weeks = c.weeks ? (c.weeks.kind === 'fixed' ? `${c.weeks.n} semanas` : c.weeks.kind === 'range' ? `${c.weeks.min} a ${c.weeks.max} semanas` : 'até a data da prova') : undefined
  const restr: { label: string; field: string; value?: string }[] = [
    { label: 'Semanas do ciclo', field: 'constraints.weeks', value: weeks },
    { label: 'Dias por semana', field: 'constraints.daysPerWeek', value: c.daysPerWeek?.length ? c.daysPerWeek.join(', ') : undefined },
    { label: 'Duração da sessão', field: 'constraints.durations', value: c.durations?.length ? c.durations.map((m) => `${m} min`).join(', ') : undefined },
  ]
  const other = gaps.filter((g) => !['tiers', 'exercises', 'splits', 'phases', 'periodization', 'constraints'].some((p) => gapsOf([g], p).length))
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={`Tiers · ${tiers.length}`} gaps={gapsOf(gaps, 'tiers')} empty={!tiers.length}>
          <table className="w-full min-w-[420px] text-[15px]">
            <thead>
              <tr className="border-b border-border">
                <th className={th}>tier</th>
                <th className={th}>papel</th>
                <th className={th}>reps</th>
                <th className={th}>descanso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {tiers.map((t) => (
                <tr key={t.tier}>
                  <td className={cx(td, 'font-bold')}>{t.tier}</td>
                  <td className={td}>{cell(t.label ?? t.role)}</td>
                  <td className={td}>{cell(t.reps)}</td>
                  <td className={td}>{cell(t.rest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Restrições" gaps={gapsOf(gaps, 'constraints').filter((g) => !restr.some((r) => r.field === g.field))} empty={false}>
          <dl className="divide-y divide-border/60 text-[15px]">
            {restr.map((r) => {
              const g = gaps.find((x) => x.field === r.field)
              return (
                <div key={r.field} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className="text-right">
                    {r.value ?? <span className="font-bold text-warn">{DASH}</span>}
                    {!r.value && g && <span className="block text-[13px] text-warn">{g.question}</span>}
                  </dd>
                </div>
              )
            })}
          </dl>
        </Section>
      </div>

      <Section title={`Exercícios · ${exercises.length}`} gaps={gapsOf(gaps, 'exercises')} empty={!exercises.length}>
        <table className="w-full min-w-[480px] text-[15px]">
          <thead>
            <tr className="border-b border-border">
              <th className={th}>exercício</th>
              <th className={th}>tier</th>
              <th className={th}>grupo</th>
              <th className={th}>equipamento</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {exercises.map((e) => (
              <tr key={e.name}>
                <td className={td}>{e.name}</td>
                <td className={cx(td, 'font-bold')}>{e.tier}</td>
                <td className={td}>{cell(e.group)}</td>
                <td className={td}>{cell(e.equipment)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={`Splits · ${splits.length}`} gaps={gapsOf(gaps, 'splits')} empty={!splits.length}>
          <ul className="divide-y divide-border/60">
            {splits.map((s, i) => (
              <li key={s.id ?? i} className="px-4 py-2.5">
                <div className="font-medium">
                  {s.freq}× por semana · {s.name}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[13px]">
                  {s.days.map((d) => (
                    <span key={d.label} className="rounded border border-border px-1.5 py-0.5">
                      <b>{d.label}</b>: {d.exercises.join(', ') || DASH}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={`Fases da periodização · ${phases.length}`} gaps={gapsOf(gaps, 'phases')} empty={!phases.length}>
          <ul className="flex flex-wrap gap-2 px-4 py-3">
            {phases.map((p) => (
              <li key={p.id}>
                <Badge tone={p.deload ? 'info' : 'muted'}>
                  {p.name}
                  {p.deload ? ' · deload' : ''}
                </Badge>
              </li>
            ))}
            {!phases.some((p) => p.deload) && <li className="text-[13px] text-muted-foreground">sem deload</li>}
          </ul>
        </Section>
      </div>

      <Section title={`Periodização · ${period.length} semana(s)`} gaps={gapsOf(gaps, 'periodization')} empty={!period.length}>
        <table className="w-full min-w-[520px] text-[15px]">
          <thead>
            <tr className="border-b border-border">
              <th className={th}>semana</th>
              <th className={th}>fase</th>
              {tierIds.map((t) => (
                <th key={t} className={th}>
                  tier {t} <span className="font-normal">(séries × reps · RIR)</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {period.map((w) => {
              const ph = phases.find((p) => p.id === w.phaseId)
              return (
                <tr key={w.week} className={ph?.deload ? 'bg-info/5' : undefined}>
                  <td className={cx(td, 'font-mono')}>S{w.week}</td>
                  <td className={td}>{ph ? `${ph.name}${ph.deload ? ' · deload' : ''}` : w.phaseId}</td>
                  {tierIds.map((t) => {
                    const v = w.byTier[t]
                    return (
                      <td key={t} className={cx(td, 'font-mono text-[13px]')}>
                        {cell(v?.sets)} × {cell(v?.reps)} · {cell(v?.rir)}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </Section>

      {other.length > 0 && (
        <Card pad={false} title={`Outras lacunas · ${other.length}`}>
          <Gaps gaps={other} />
        </Card>
      )}
    </div>
  )
}

function ReviewStep({ d, info, onChange, onBack }: { d: DraftView; info: DraftInfo; onChange: (d: DraftView) => void; onBack: () => void }) {
  const navigate = useNavigate()
  const canCreate = useCan()('produtos:criar')
  const [fix, setFix] = useState('')
  const [busy, setBusy] = useState<'fix' | 'accept' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const missing = [!info.name && 'nome', !info.slug && 'slug', !info.modality && 'modalidade', !info.baseFamily && 'família base'].filter(Boolean)
  const run = async (kind: 'fix' | 'accept') => {
    setBusy(kind)
    setError(null)
    try {
      if (kind === 'fix') {
        onChange(await reviseDraft(d.id, fix))
        setFix('')
      } else navigate(`/works/${(await acceptDraft(d.id, info)).workId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <b className="font-display text-xl">{info.name || DASH}</b>
          {info.slug && <Mono>{info.slug}</Mono>}
          {info.modality && <Badge tone="info">{info.modality}</Badge>}
          {info.baseFamily && <Badge>família {info.baseFamily}</Badge>}
          <Badge tone="warn">rascunho · ainda não é trabalho</Badge>
        </div>
        {d.rules ? <RulesReview rules={d.rules} gaps={d.gaps} /> : <Card title="Regras propostas"><Empty>O assistente ainda está montando as regras…</Empty></Card>}
      </div>
      <div className="space-y-4 lg:sticky lg:top-4">
        <Card title={`Lacunas · ${d.gaps.length}`}>
          {d.gaps.length ? (
            <p className="text-[15px] text-muted-foreground">
              Ficam em <b className="text-warn">{DASH}</b> com a pergunta. Responda em “pedir correções”, ou aceite e o assistente pergunta no trabalho — <b className="text-foreground">nada é preenchido por suposição</b>.
            </p>
          ) : (
            <p className="text-[15px] text-ok">✓ nada faltando no pedido e nos anexos</p>
          )}
        </Card>
        <Card title="Pedir correções">
          <textarea value={fix} onChange={(e) => setFix(e.target.value)} rows={3} placeholder="ex.: o descanso do tier B é 60 s; as sessões são de 30 min…" className={cx(inputCls, 'h-auto py-2')} />
          <Btn className="mt-2 w-full" disabled={!fix.trim() || busy !== null || !canCreate || d.state === 'revising'} onClick={() => void run('fix')}>
            {busy === 'fix' ? 'mandando…' : d.state === 'revising' ? 'o assistente está corrigindo…' : 'pedir correções'}
          </Btn>
        </Card>
        <Card>
          <GuardBtn cap="produtos:criar" variant="primary" className="w-full" disabled={!d.rules || missing.length > 0 || busy !== null || d.state === 'revising'} onClick={() => void run('accept')}>
            {busy === 'accept' ? 'abrindo…' : 'aceitar e abrir trabalho'}
          </GuardBtn>
          {missing.length > 0 && (
            <p className="mt-2 text-[13px] text-warn">
              falta: {missing.join(', ')} ·{' '}
              <button type="button" className="underline" onClick={onBack}>
                preencher
              </button>
            </p>
          )}
          {error && <p className="mt-2 text-[13px] text-bad">✕ {error}</p>}
          <p className="mt-2 text-[13px] text-muted-foreground">
            Abre o trabalho <Mono>novo-produto</Mono> com cópias (worktrees) dos 3 repos e a fonte única <Mono>skills/{info.slug || '…'}/rules.json</Mono>. Spec e protótipo vêm primeiro, para você validar. Nada vai para o ar.
          </p>
        </Card>
        <Talk d={d} />
      </div>
    </div>
  )
}
