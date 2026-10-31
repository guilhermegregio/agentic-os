import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { GuardBtn } from '~/components/access'
import { Badge, Btn, Loading, PageHeader } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getSync, openSyncWork, refreshSync } from './api'
import type { DriftCheck, MatrixRow } from './types'

/** Checagens técnicas entre os três repos (a visão simples está em Produto → Perguntas). */
export function SyncPage() {
  const { data, loading, setData } = useApi(getSync)
  const [running, setRunning] = useState(false)
  if (loading || !data) return <Loading />
  const red = data.checks.filter((c) => !c.ok).length
  return (
    <>
      <PageHeader
        title="Checagens técnicas"
        subtitle={`Conferências automáticas entre app, Mastra, skills e scripts · ${ago(data.generatedAt)}`}
        actions={
          <>
            <Badge tone={red ? 'bad' : 'ok'}>{red ? `${red} com problema` : 'tudo certo'}</Badge>
            <Btn
              disabled={running}
              onClick={async () => {
                setRunning(true)
                try {
                  setData(await refreshSync(data.root))
                } finally {
                  setRunning(false)
                }
              }}
            >
              {running ? 'rodando…' : '↻ rodar de novo'}
            </Btn>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        {data.checks.map((c) => (
          <CheckCard key={c.id} check={c} />
        ))}
      </div>
      {data.matrix.length > 0 && <Matrix rows={data.matrix} />}
    </>
  )
}

/** Matriz do catálogo: o que cada produto usa em cada repo. */
function Matrix({ rows }: { rows: MatrixRow[] }) {
  const list = (xs: string[]) => (xs.length ? xs.join(', ') : '—')
  return (
    <div className="mt-5 overflow-hidden rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-2 text-[15px] font-medium">Catálogo: produto × anamnese, workflow, scripts, skills e agents</div>
      <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] table-fixed text-[13px]">
        <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border">
            <th className="sticky left-0 z-10 w-32 bg-card px-4 py-2 font-medium md:w-40">produto</th>
            <th className="px-2 py-2 font-medium">anamnese</th>
            <th className="px-2 py-2 font-medium">workflow</th>
            <th className="px-2 py-2 font-medium">scripts</th>
            <th className="px-2 py-2 font-medium">skills</th>
            <th className="px-2 py-2 font-medium">agents</th>
          </tr>
        </thead>
        <tbody className="align-top font-mono text-[13px] text-muted-foreground">
          {rows.map((r) => (
            <tr key={r.product} className="border-b border-border/60 last:border-0">
              <td className="sticky left-0 z-10 bg-card px-4 py-2 font-sans text-[15px] text-foreground">
                {PRODUCTS[r.product].icon} {PRODUCTS[r.product].short}
              </td>
              <td className="px-2 py-2 break-words">{r.anamnese}</td>
              <td className={cx('px-2 py-2 break-words', !r.workflow && 'text-bad')}>{r.workflow ?? 'não encontrado'}</td>
              <td className="px-2 py-2 break-words">{list(r.scripts)}</td>
              <td className="px-2 py-2 break-words">{list(r.skills)}</td>
              <td className="px-2 py-2 break-words">{list(r.agents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  )
}

function CheckCard({ check: c }: { check: DriftCheck }) {
  const [open, setOpen] = useState(!c.ok)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  return (
    <div className={cx('rounded-lg border bg-card', c.ok ? 'border-border' : 'border-bad/40')}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className={cx('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[13px] font-bold', c.ok ? 'bg-ok/20 text-ok' : 'bg-bad/20 text-bad')}>{c.ok ? '✓' : '✕'}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <span className="break-all font-mono">{c.id}</span>
            {c.product && <Badge>{PRODUCTS[c.product].short}</Badge>}
          </span>
          <span className="block text-[15px] font-medium">{c.title}</span>
          <span className={cx('block text-[13px]', c.ok ? 'text-muted-foreground' : 'text-bad')}>{c.summary}</span>
        </span>
        <span className="text-[13px] text-muted-foreground">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="border-t border-border px-4 py-3">
          <ul className="space-y-1 break-words font-mono text-[13px] text-muted-foreground">
            {c.details.map((d) => (
              <li key={d}>• {d}</li>
            ))}
          </ul>
          {error && <div className="mt-2 text-[13px] text-bad">não deu para abrir o trabalho: {error}</div>}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            {c.product && (
              <Link to={`/products/${c.product}?tab=perguntas`}>
                <Btn size="sm" variant="ghost">ver perguntas</Btn>
              </Link>
            )}
            {c.openWorkId ? (
              <Btn size="sm" onClick={() => navigate(`/works/${c.openWorkId}`)}>já em {c.openWorkId} →</Btn>
            ) : (
              !c.ok && (
                <GuardBtn
                  cap="trabalhos:criar"
                  size="sm"
                  variant="primary"
                  disabled={opening}
                  onClick={async () => {
                    setOpening(true)
                    setError(null)
                    try {
                      const { workId } = await openSyncWork(c.id)
                      navigate(`/works/${workId}`)
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e))
                    } finally {
                      setOpening(false)
                    }
                  }}
                >
                  {opening ? 'abrindo…' : 'abrir trabalho de sync'}
                </GuardBtn>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}
