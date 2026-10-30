import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Badge, Btn, Loading, PageHeader } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getSync, openSyncWork } from './api'
import type { DriftCheck } from './types'

/** Checagens técnicas entre os três repos (a visão simples está em Produto → Perguntas). */
export function SyncPage() {
  const { data, loading, reload } = useApi(getSync)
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
            <Btn onClick={reload}>↻ rodar de novo</Btn>
          </>
        }
      />
      <div className="grid grid-cols-2 items-start gap-3">
        {data.checks.map((c) => (
          <CheckCard key={c.id} check={c} />
        ))}
      </div>
    </>
  )
}

function CheckCard({ check: c }: { check: DriftCheck }) {
  const [open, setOpen] = useState(!c.ok)
  const navigate = useNavigate()
  return (
    <div className={cx('rounded-lg border bg-card', c.ok ? 'border-border' : 'border-bad/40')}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className={cx('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold', c.ok ? 'bg-ok/20 text-ok' : 'bg-bad/20 text-bad')}>{c.ok ? '✓' : '✕'}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">{c.id}</span>
            {c.product && <Badge>{PRODUCTS[c.product].short}</Badge>}
          </span>
          <span className="block text-sm font-medium">{c.title}</span>
          <span className={cx('block text-xs', c.ok ? 'text-muted-foreground' : 'text-bad')}>{c.summary}</span>
        </span>
        <span className="text-xs text-muted-foreground">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="border-t border-border px-4 py-3">
          <ul className="space-y-1 font-mono text-[11px] text-muted-foreground">
            {c.details.map((d) => (
              <li key={d}>• {d}</li>
            ))}
          </ul>
          <div className="mt-3 flex justify-end gap-2">
            {c.product && (
              <Link to={`/products/${c.product}?tab=perguntas`}>
                <Btn size="sm" variant="ghost">ver perguntas</Btn>
              </Link>
            )}
            {c.openWorkId ? (
              <Btn size="sm" onClick={() => navigate(`/works/${c.openWorkId}`)}>já em {c.openWorkId} →</Btn>
            ) : (
              !c.ok && (
                <Btn
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const { workId } = await openSyncWork(c.id)
                    navigate(`/works/${workId}`)
                  }}
                >
                  abrir trabalho de sync
                </Btn>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}
