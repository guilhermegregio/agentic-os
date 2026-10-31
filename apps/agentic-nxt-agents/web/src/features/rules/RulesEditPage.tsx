// Mudar regras de um gerador: adicionar/remover exercício, trocar tier, editar célula da
// periodização. Nada é salvo aqui: o fim é "abrir trabalho com essa mudança", que cria um
// trabalho `regras` (o operador altera as cópias no worktree). O servidor valida cada item
// contra a main (`POST …/rules/preview`) e a tela mostra o resumo antes → depois, as
// recusas com o motivo e as cópias (repo e arquivo) que vão mudar.
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { GuardBtn } from '~/components/access'
import { useAsk } from '~/components/Assistant'
import { AttachmentPicker, useAttachments } from '~/components/AssistantAttachments'
import { Badge, Btn, Card, Empty, Field, inputCls, Loading, Mono } from '~/components/ui'
import { cx } from '~/lib/format'
import { PRODUCTS, REPOS, type ProductId } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getExerciseCatalog, getRules, openRulesWork, openRulesWorkFromAttachments, previewChanges } from './api'
import { periodCellDiff, TierBadge } from './RulesView'
import type { CatalogExercise, ChangeSetPreview, GeneratorRules, RuleChange, Tier } from './types'

const TIERS: Tier[] = ['S', 'A', 'B']
/** Tiers do gerador (os declarados; sem declaração, S/A/B). */
const tiersOf = (r: GeneratorRules): Tier[] => (r.tiers.length ? r.tiers.map((t) => t.tier) : TIERS)
const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
const FIELD_LABEL = { rir: 'RIR', reps: 'reps', sets: 'séries' } as const

/** `?exemplo=1`: já abre com um change-set de exemplo (para revisar o layout). */
const EXAMPLE: RuleChange[] = [
  { kind: 'add', exercise: 'Leg Press Unilateral', tier: 'A', group: 'Quadríceps', video: null },
  { kind: 'tier', exercise: 'Rotação no Cabo', from: 'B', to: 'A' },
  { kind: 'remove', exercise: 'Push-up Déficit BW' },
  { kind: 'period', week: 4, field: 'sets', tier: 'B', from: '5', to: '4' },
]

const keyOf = (c: RuleChange) => (c.kind === 'period' ? `p:${c.week}:${c.field}:${c.tier}` : `${c.kind === 'add' ? 'a' : 'x'}:${c.exercise}`)

export function RulesEditPage() {
  const { id = 'weight-training' } = useParams()
  const product = id as ProductId
  const [params] = useSearchParams()
  const gen = params.get('gen') ?? undefined
  const { data } = useApi(() => getRules(product, gen), [product, gen])
  const { data: catalog } = useApi(getExerciseCatalog)
  const [changes, setChanges] = useState<RuleChange[]>(params.get('exemplo') === '1' ? EXAMPLE : [])
  const ask = useAsk()

  if (!data || !catalog) return <Loading />
  const r = data.generator
  const upsert = (c: RuleChange) => setChanges((xs) => [...xs.filter((x) => keyOf(x) !== keyOf(c)), c])
  const drop = (k: string) => setChanges((xs) => xs.filter((x) => keyOf(x) !== k))

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/products/${product}?tab=regras&gen=${r.id}`} className="text-[13px] text-muted-foreground hover:text-foreground">
            ← Regras · {PRODUCTS[product].name}
          </Link>
          <h1 className="mt-1 font-display text-[24px] font-bold md:text-[28px]">Mudar regras · {r.label}</h1>
          <p className="text-[15px] text-muted-foreground">Monte a mudança aqui. Nada vai para o ar: no fim, abre um trabalho que altera todas as cópias e testa antes da sua validação.</p>
        </div>
        <Btn variant="primary" onClick={() => ask({ product, about: `regras ${r.id}`, draft: `No ${r.label}, quero mudar…` })}>
          💬 pedir ajuste
        </Btn>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          <AddExercise r={r} catalog={catalog} onAdd={upsert} />
          <ExerciseList r={r} changes={changes} onChange={upsert} onUndo={drop} />
          <PeriodEditor r={r} changes={changes} onChange={upsert} onUndo={drop} />
        </div>
        <ChangeSet product={product} r={r} changes={changes} onUndo={drop} />
      </div>
    </>
  )
}

// --- adicionar ------------------------------------------------------------------

function AddExercise({ r, catalog, onAdd }: { r: GeneratorRules; catalog: CatalogExercise[]; onAdd: (c: RuleChange) => void }) {
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<CatalogExercise | null>(null)
  const tiers = tiersOf(r)
  const [tier, setTier] = useState<Tier>(tiers.includes('A') ? 'A' : tiers[0])
  const [group, setGroup] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const inList = new Set(r.exercises.map((e) => e.name))
  const groups = [...new Set(r.exercises.map((e) => e.group).filter((g): g is string => !!g))]
  const hits = q.length >= 2 && !picked ? catalog.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : []
  return (
    <Card title="Adicionar exercício">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <Field label="exercício (catálogo do app)">
          <div className="relative">
            <input
              value={picked?.name ?? q}
              onChange={(e) => {
                setPicked(null)
                setRefused(null)
                setQ(e.target.value)
              }}
              placeholder="digite 2 letras… ex.: leg press"
              className={inputCls}
            />
            {hits.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-border bg-[var(--brand-bg-alt)] shadow-xl shadow-black/40">
                {hits.map((c) => (
                  <li key={c.name}>
                    <button
                      type="button"
                      disabled={inList.has(c.name)}
                      onClick={() => {
                        setPicked(c)
                        if (c.group && groups.includes(c.group)) setGroup(c.group)
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[15px] hover:bg-muted disabled:opacity-40"
                    >
                      <span>
                        {c.name}
                        <span className="ml-2 text-[13px] text-muted-foreground">{c.group ?? '—'}</span>
                      </span>
                      {inList.has(c.name) ? <span className="text-[13px] text-muted-foreground">já está</span> : c.video ? <span className="text-[13px] text-ok">▶ vídeo</span> : <span className="text-[13px] text-warn">sem vídeo</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>
        <Field label="tier">
          <div className="flex gap-1">
            {tiers.map((t) => (
              <Btn key={t} variant={tier === t ? 'primary' : 'outline'} onClick={() => setTier(t)} className="w-10">
                {t}
              </Btn>
            ))}
          </div>
        </Field>
        <Field label="grupo">
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={cx(inputCls, 'w-44')}>
            <option value="">do catálogo</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </Field>
      </div>
      {picked && !picked.video && (
        <div role="alert" className="mt-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn">
          ⚠ <b>Sem vídeo no card.</b> “{picked.name}” não tem vídeo no catálogo do app — o aluno vê o card sem o botão de vídeo. O trabalho pode cadastrar o vídeo junto.
        </div>
      )}
      {picked?.video && <div className="mt-3 text-[13px] text-ok">▶ tem vídeo no catálogo · <span className="font-mono text-muted-foreground">{picked.slug}</span></div>}
      {refused && (
        <div role="alert" className="mt-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">
          ✕ {refused}
        </div>
      )}
      <div className="mt-3 flex justify-end">
        <Btn
          variant="primary"
          disabled={!picked && clean(q).length < 2}
          onClick={() => {
            // lista curada sem sinônimo: só entra o nome exato do catálogo
            const hit = picked ?? catalog.find((c) => clean(c.name) === clean(q)) ?? null
            if (!hit) return setRefused(`“${clean(q)}”: o nome não está na lista do catálogo do app. Escolha uma sugestão — sinônimo não vale como o mesmo exercício.`)
            if (inList.has(hit.name)) return setRefused(`“${hit.name}” já está na lista curada`)
            onAdd({ kind: 'add', exercise: hit.name, tier, ...(group || hit.group ? { group: group || hit.group } : {}), video: hit.video })
            setPicked(null)
            setRefused(null)
            setQ('')
          }}
        >
          + adicionar à mudança
        </Btn>
      </div>
    </Card>
  )
}

// --- lista curada (remover / mudar tier) --------------------------------------------

function ExerciseList({ r, changes, onChange, onUndo }: { r: GeneratorRules; changes: RuleChange[]; onChange: (c: RuleChange) => void; onUndo: (k: string) => void }) {
  const [q, setQ] = useState('')
  const changed = (name: string) => changes.find((c) => c.kind !== 'period' && c.kind !== 'add' && c.exercise === name)
  const added = changes.filter((c): c is Extract<RuleChange, { kind: 'add' }> => c.kind === 'add')
  const rows = r.exercises.filter((e) => !q || e.name.toLowerCase().includes(q.toLowerCase()))
  const shown = q ? rows : [...rows.filter((e) => changed(e.name)), ...rows.filter((e) => !changed(e.name))].slice(0, q ? undefined : 14)
  return (
    <Card title={`Exercícios curados · ${r.exercises.length}`} pad={false} actions={<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="buscar…" className={cx(inputCls, 'h-8 w-36 text-[13px] sm:w-48')} />}>
      <ul className="divide-y divide-border/60">
        {added.map((c) => (
          <li key={c.exercise} className="flex flex-wrap items-center gap-2 bg-ok/10 px-4 py-2">
            <Badge tone="ok">+ nova</Badge>
            <span className="min-w-0 flex-1 font-medium">{c.exercise}</span>
            <TierBadge tier={c.tier} />
            {!c.video && <Badge tone="warn">sem vídeo</Badge>}
            <Btn size="sm" variant="ghost" onClick={() => onUndo(`a:${c.exercise}`)}>
              desfazer
            </Btn>
          </li>
        ))}
        {shown.map((e) => {
          const c = changed(e.name)
          const removed = c?.kind === 'remove'
          const newTier = c?.kind === 'tier' ? c.to : null
          return (
            <li key={e.name} className={cx('flex flex-wrap items-center gap-2 px-4 py-2', removed && 'bg-bad/10', newTier && 'bg-warn/10')}>
              <span className={cx('min-w-0 flex-1', removed && 'text-bad line-through')}>
                {e.name}
                <span className="ml-2 text-[13px] text-muted-foreground">{e.group ?? '—'}</span>
              </span>
              <div className="flex items-center gap-1" role="group" aria-label={`tier de ${e.name}`}>
                {tiersOf(r).map((t) => {
                  const on = (newTier ?? e.tier) === t
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={removed}
                      onClick={() => (t === e.tier ? c && onUndo(`x:${e.name}`) : onChange({ kind: 'tier', exercise: e.name, from: e.tier, to: t }))}
                      className={cx('size-7 rounded border text-[13px] font-bold disabled:opacity-30', on ? (newTier === t ? 'border-warn bg-warn text-black' : 'border-primary bg-primary/20 text-primary') : 'border-border text-muted-foreground hover:text-foreground')}
                    >
                      {t}
                    </button>
                  )
                })}
              </div>
              {c ? (
                <Btn size="sm" variant="ghost" onClick={() => onUndo(`x:${e.name}`)}>
                  desfazer
                </Btn>
              ) : (
                <Btn size="sm" variant="danger" onClick={() => onChange({ kind: 'remove', exercise: e.name })}>
                  remover
                </Btn>
              )}
            </li>
          )
        })}
      </ul>
      {!q && rows.length > shown.length && <div className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">+{rows.length - shown.length} — use a busca para achar outro exercício</div>}
    </Card>
  )
}

// --- periodização (células editáveis) ---------------------------------------------

function PeriodEditor({ r, changes, onChange, onUndo }: { r: GeneratorRules; changes: RuleChange[]; onChange: (c: RuleChange) => void; onUndo: (k: string) => void }) {
  const edited = (week: number, field: 'rir' | 'reps' | 'sets', tier: Tier) => changes.find((c) => c.kind === 'period' && c.week === week && c.field === field && c.tier === tier) as Extract<RuleChange, { kind: 'period' }> | undefined
  return (
    <Card title="Periodização · clique numa célula para editar" pad={false}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[13px]">
          <thead>
            <tr className="border-b border-border text-left uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-2 font-medium">semana</th>
              {(['rir', 'reps', 'sets'] as const).map((f) => (
                <th key={f} colSpan={tiersOf(r).length} className="border-l border-border px-2 py-2 text-center font-medium">
                  {FIELD_LABEL[f]} · {tiersOf(r).join(' / ')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.periodization.map((w) => (
              <tr key={w.week} className={cx('border-b border-border/50 last:border-0', w.deload && 'bg-info/10')}>
                <td className="px-4 py-1.5">
                  <span className="font-display text-[15px] font-bold">S{w.week}</span> <span className="text-muted-foreground">{r.phases.find((p) => p.id === w.phaseId)?.name ?? w.phaseId}</span>
                </td>
                {(['rir', 'reps', 'sets'] as const).flatMap((f) =>
                  tiersOf(r).map((t, i) => {
                    const e = edited(w.week, f, t)
                    const d = periodCellDiff(w, f, t)[0]
                    const cur = w.byTier[t]?.[f] ?? ''
                    return (
                      <td key={`${f}${t}`} className={cx('px-1 py-1 text-center', i === 0 && 'border-l border-border')}>
                        <input
                          aria-label={`S${w.week} ${FIELD_LABEL[f]} ${t}`}
                          title={d ? `cópia divergente — ${d.text}` : undefined}
                          value={e?.to ?? cur}
                          onChange={(ev) => {
                            const v = ev.target.value
                            if (v === cur) onUndo(`p:${w.week}:${f}:${t}`)
                            else onChange({ kind: 'period', week: w.week, field: f, tier: t, from: cur, to: v })
                          }}
                          className={cx(
                            'h-7 w-14 rounded border bg-transparent text-center font-mono outline-none focus:border-ring',
                            e ? 'border-warn bg-warn/15 text-warn' : d ? 'border-bad/40 text-bad' : 'border-transparent hover:border-border',
                          )}
                        />
                      </td>
                    )
                  }),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">
        Vermelho = uma das cópias (skill, script) já está diferente. Amarelo = o que você mudou.
      </p>
    </Card>
  )
}

// --- change-set --------------------------------------------------------------------

function ChangeSet({ product, r, changes, onUndo }: { product: ProductId; r: GeneratorRules; changes: RuleChange[]; onUndo: (k: string) => void }) {
  const [preview, setPreview] = useState<ChangeSetPreview | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [workId, setWorkId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sig = useMemo(() => JSON.stringify(changes), [changes])
  useEffect(() => {
    setWorkId(null)
    if (!changes.length) return setPreview(null)
    let alive = true
    previewChanges(product, r.id, changes).then(
      (p) => {
        if (!alive) return
        setPreview(p)
        setError(null)
      },
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      alive = false
    }
  }, [sig])
  const repos = [...new Set(preview?.files.map((f) => f.repo) ?? [])]
  const refusedAt = (i: number) => preview?.rejected.find((x) => x.index === i)?.reason
  const refused = preview?.rejected.length ?? 0

  return (
    <div id="mudanca" className="space-y-4 lg:sticky lg:top-4">
      <Card title={`Mudança · ${changes.length} ${changes.length === 1 ? 'item' : 'itens'}`} actions={<Badge tone={changes.length ? 'warn' : 'muted'}>{preview?.live === false || !preview ? 'ainda não está no ar' : 'no ar'}</Badge>}>
        {!changes.length ? (
          <Empty>Adicione, remova, troque o tier de um exercício ou edite uma célula da periodização.</Empty>
        ) : (
          <>
            <ol className="space-y-1.5 text-[15px]">
              {changes.map((c, i) => (
                <li key={keyOf(c)} className="flex items-start gap-2">
                  <span className="mt-0.5 font-mono text-[13px] text-muted-foreground">{i + 1}.</span>
                  <span className="min-w-0 flex-1">
                    <span className={refusedAt(i) ? 'text-bad line-through' : undefined}>{preview?.summary[i] ?? '…'}</span>
                    {refusedAt(i) && <span className="block text-[13px] text-bad">✕ recusada: {refusedAt(i)}</span>}
                  </span>
                  <button type="button" onClick={() => onUndo(keyOf(c))} className="shrink-0 text-[13px] text-muted-foreground hover:text-bad">
                    desfazer
                  </button>
                </li>
              ))}
            </ol>
            {preview && preview.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 rounded-md border border-warn/30 bg-warn/10 p-2.5 text-[13px] text-warn">
                {preview.warnings.map((w) => (
                  <li key={w}>⚠ {w}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>

      {preview && (
        <Card title={`Arquivos que serão tocados · ${preview.files.length} cópias`} pad={false} actions={<span className="text-[13px] text-muted-foreground">{repos.length} repos</span>}>
          <ul className="divide-y divide-border/60">
            {preview.files.map((f) => (
              <li key={f.repo + f.path} className="px-4 py-2">
                <div className="flex items-center gap-2 text-[13px]">
                  <Badge tone={f.repo === 'vault-nxt' ? 'muted' : 'info'}>{f.repo === 'vault-nxt' ? 'vault-nxt' : REPOS[f.repo].label}</Badge>
                  <span className="text-muted-foreground">{f.what}</span>
                </div>
                <Mono className="mt-1 block break-all bg-transparent px-0 text-xs text-foreground/80">{f.path}</Mono>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {changes.length > 0 && (
        <Card>
          <Field label="por que mudar? (vai para o pedido do trabalho)">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="ex.: academias parceiras não têm máquina de leg press unilateral…" className={cx(inputCls, 'h-auto py-2')} />
          </Field>
          {workId ? (
            <div role="status" className="mt-3 rounded-md border border-ok/40 bg-ok/10 p-3 text-[15px] text-ok">
              ✓ Trabalho <b>{workId}</b> aberto com essa mudança. O assistente vai alterar as {preview?.files.length} cópias, rodar o ciclo no Lab e chamar você para validar.
              <Link to={`/works/${workId}`} className="mt-2 block text-primary hover:underline">
                acompanhar o trabalho →
              </Link>
            </div>
          ) : (
            <GuardBtn
              cap="regras:editar"
              variant="primary"
              className="mt-3 w-full"
              disabled={busy || !preview || refused > 0}
              onClick={async () => {
                setBusy(true)
                setError(null)
                try {
                  setWorkId((await openRulesWork(product, r.id, changes, note)).workId)
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'abrindo…' : 'abrir trabalho com essa mudança'}
            </GuardBtn>
          )}
          {refused > 0 && !workId && <p className="mt-2 text-[13px] text-bad">✕ desfaça os itens recusados para abrir o trabalho</p>}
          {error && <p className="mt-2 text-[13px] text-bad">✕ {error}</p>}
          <p className="mt-2 text-[13px] text-muted-foreground">Nada é salvo direto: o trabalho cria uma cópia (worktree) de cada repo, faz a mudança e testa.</p>
        </Card>
      )}

      <AttachRequest product={product} r={r} changes={changes} refused={refused} />
    </div>
  )
}

// --- mudar regras a partir de anexos ---------------------------------------------------

/**
 * Planilha, PDF ou foto do coach: abre o trabalho `regras` sem change-set; o assistente lê
 * os anexos e manda uma proposta item a item com a origem, que você aceita (ou corrige)
 * no trabalho. As mudanças marcadas na tela vão junto, como parte do pedido.
 */
function AttachRequest({ product, r, changes, refused }: { product: ProductId; r: GeneratorRules; changes: RuleChange[]; refused: number }) {
  const files = useAttachments()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [workId, setWorkId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  return (
    <Card title="Mudar a partir de arquivos">
      <p className="mb-3 text-[13px] text-muted-foreground">
        O assistente lê os anexos e <b className="text-foreground">propõe</b> a mudança item a item, dizendo de qual anexo veio cada uma. O que ele não entender vira pergunta. Nada é aplicado antes de você aceitar a proposta.
      </p>
      <AttachmentPicker state={files} />
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="o que mudou? ex.: o coach atualizou a tier list e a periodização da semana 4…" className={cx(inputCls, 'mt-3 h-auto py-2')} />
      {workId ? (
        <div role="status" className="mt-3 rounded-md border border-ok/40 bg-ok/10 p-3 text-[15px] text-ok">
          ✓ Trabalho <b>{workId}</b> aberto com os anexos. Quando a proposta chegar, revise e aceite lá.
          <Link to={`/works/${workId}`} className="mt-2 block text-primary hover:underline">
            acompanhar o trabalho →
          </Link>
        </div>
      ) : (
        <GuardBtn
          cap="regras:editar"
          variant="primary"
          className="mt-3 w-full"
          disabled={!files.ids.length || files.uploading || busy || refused > 0}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              const out = await openRulesWorkFromAttachments({ product, generator: r.id, label: r.label, hasSource: r.origin === 'fonte-unica', changes, text: text.trim(), attachments: files.ids })
              setWorkId(out.workId ?? out.id ?? null)
              files.clear()
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'abrindo…' : `abrir trabalho com ${files.ids.length || 'os'} anexo(s)${changes.length ? ` e ${changes.length} mudança(s)` : ''}`}
        </GuardBtn>
      )}
      {error && <p className="mt-2 text-[13px] text-bad">✕ {error}</p>}
    </Card>
  )
}
