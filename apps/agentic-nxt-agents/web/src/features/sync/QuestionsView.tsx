import { Fragment, useState } from 'react'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Loading, Tabs } from '~/components/ui'
import { cx } from '~/lib/format'
import type { ProductId, Version } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getQuestions } from './api'
import type { Question, Surface, SurfaceState } from './types'

const surfaces: { id: Surface; label: string; hint: string }[] = [
  { id: 'anamnese', label: 'Anamnese', hint: 'formulário de entrada no app' },
  { id: 'preferencias', label: 'Preferências', hint: '/plan/<produto>/preferences' },
  { id: 'resumo', label: 'Resumo do plano', hint: '/plan/<produto>' },
  { id: 'mastra', label: 'Mastra', hint: 'confere as respostas' },
  { id: 'gerador', label: 'Gerador', hint: 'muda o treino?' },
]

const stateCls: Record<SurfaceState, string> = {
  ok: 'border-ok/30 bg-ok/10 text-ok',
  diff: 'border-bad/40 bg-bad/15 text-bad',
  missing: 'border-warn/30 bg-warn/10 text-warn',
  free: 'border-info/30 bg-info/10 text-info',
  'n/a': 'border-border text-muted-foreground',
}
const stateIcon: Record<SurfaceState, string> = { ok: '✓', diff: '✕', missing: '!', free: '~', 'n/a': '—' }
const changeLabel: Record<NonNullable<Question['change']>, string> = { added: 'nova', removed: 'removida', changed: 'alterada' }
const stateLabel: Record<SurfaceState, string> = { ok: 'pareado', diff: 'desencontrado', missing: 'não aparece', free: 'aceita qualquer valor', 'n/a': 'não se aplica' }

export function QuestionsView({ product }: { product: ProductId }) {
  const [version, setVersion] = useState<Version>('main')
  const [open, setOpen] = useState<string | null>(null)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const { data } = useApi(() => getQuestions(product, version), [product, version])
  const ask = useAsk()
  if (!data) return <Loading />

  const broken = data.questions.filter((q) => Object.values(q.surfaces).some((c) => c.state === 'diff'))
  const notEditable = data.questions.filter((q) => q.surfaces.preferencias.state === 'missing')
  const rows = onlyProblems ? data.questions.filter((q) => broken.includes(q) || notEditable.includes(q)) : data.questions
  const sections = [...new Set(rows.map((q) => q.section))]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Tabs<Version> value={version} onChange={setVersion} items={data.versions.map((v) => ({ value: v.id, label: v.label }))} />
          {version !== 'main' && <span className="text-[13px] text-warn">mostrando como fica com o trabalho {version} (ainda não está no ar)</span>}
        </div>
        <div className="flex items-center gap-3 text-[13px]">
          <span>{data.questions.length} perguntas</span>
          <Badge tone={broken.length ? 'bad' : 'ok'}>{broken.length ? `${broken.length} desencontrada(s)` : 'tudo pareado'}</Badge>
          {notEditable.length > 0 && <Badge tone="warn">{notEditable.length} não editáveis depois</Badge>}
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} className="accent-[var(--primary)]" />
            só problemas
          </label>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full table-fixed text-[15px]">
          <thead>
            <tr className="border-b border-border text-left text-[13px] uppercase tracking-wider text-muted-foreground">
              <th className="w-[34%] px-4 py-2 font-medium">pergunta e opções</th>
              {surfaces.map((s) => (
                <th key={s.id} className="px-1.5 py-2 font-medium">
                  {s.label}
                  <div className="font-normal normal-case tracking-normal text-muted-foreground/70">{s.hint}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((sec) => (
              <Fragment key={sec}>
                <tr className="bg-background/60">
                  <td colSpan={6} className="px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {sec}
                  </td>
                </tr>
                {rows
                  .filter((q) => q.section === sec)
                  .map((q) => (
                    <QuestionRow key={q.key} q={q} open={open === q.key} onToggle={() => setOpen(open === q.key ? null : q.key)} onAsk={() => ask({ product, about: q.title, draft: `Na pergunta “${q.title}” (${q.key}) quero…` })} />
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-4 text-[13px] text-muted-foreground">
        {(Object.keys(stateIcon) as SurfaceState[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1">
            <span className={cx('rounded border px-1 font-mono', stateCls[s])}>{stateIcon[s]}</span> {stateLabel[s]}
          </span>
        ))}
      </div>
    </div>
  )
}

function QuestionRow({ q, open, onToggle, onAsk }: { q: Question; open: boolean; onToggle: () => void; onAsk: () => void }) {
  const bad = Object.values(q.surfaces).some((c) => c.state === 'diff')
  return (
    <>
      <tr onClick={onToggle} className={cx('cursor-pointer border-b border-border/50 align-top hover:bg-muted/30', bad && 'bg-bad/5', open && 'bg-muted/30')}>
        <td className="px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="font-medium">{q.title}</span>
            {q.change && <Badge tone={q.change === 'removed' ? 'bad' : 'warn'}>{changeLabel[q.change]}</Badge>}
          </div>
          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{q.key}</div>
          {q.options.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {q.options.map((o) => (
                <span
                  key={o.value}
                  title={o.change === 'added' ? `${o.value} · nova neste trabalho` : o.change === 'removed' ? `${o.value} · removida neste trabalho` : o.value}
                  className={cx(
                    'rounded border px-1.5 py-0.5 text-[13px]',
                    o.change === 'added' ? 'border-ok/50 bg-ok/15 text-ok' : o.change === 'removed' ? 'border-bad/40 text-bad line-through' : 'border-border text-foreground/80',
                  )}
                >
                  {o.change === 'added' && '+ nova · '}
                  {o.label}
                </span>
              ))}
            </div>
          )}
        </td>
        {surfaces.map((s) => {
          const c = q.surfaces[s.id]
          return (
            <td key={s.id} className="px-1.5 py-2.5">
              <div className={cx('rounded border px-2 py-1.5 text-[13px] leading-snug', stateCls[c.state])}>
                <span className="mr-1 font-mono font-bold">{stateIcon[c.state]}</span>
                {c.text}
              </div>
            </td>
          )
        })}
      </tr>
      {open && (
        <tr className="border-b border-border bg-background/40">
          <td colSpan={6} className="px-4 py-3">
            <div className="grid grid-cols-5 gap-3">
              {surfaces.map((s) => {
                const c = q.surfaces[s.id]
                const want = q.options.map((o) => o.value)
                return (
                  <div key={s.id} className="min-w-0 text-[13px]">
                    <div className="mb-1 font-semibold">{s.label}</div>
                    {c.values ? (
                      <div className="flex flex-wrap gap-1 font-mono">
                        {[...new Set([...want, ...c.values])].map((v) => {
                          const has = c.values!.includes(v)
                          const extra = !want.includes(v)
                          return (
                            <span key={v} className={cx('rounded px-1', !has ? 'bg-bad/20 text-bad line-through' : extra ? 'bg-warn/20 text-warn' : 'bg-muted text-foreground/80')}>
                              {v}
                            </span>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="text-muted-foreground">{c.text}</div>
                    )}
                    {c.ref && <div className="mt-1 truncate font-mono text-xs text-muted-foreground/80" title={c.ref}>{c.ref}</div>}
                  </div>
                )
              })}
            </div>
            <div className="mt-3 flex justify-end">
              <Btn size="sm" variant="primary" onClick={onAsk}>
                pedir ajuste nesta pergunta →
              </Btn>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
