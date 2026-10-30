import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Btn, Card, Loading, PageHeader } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { getSync, openSyncWork } from './api'
import type { CellState, DriftCheck, SyncLayer } from './types'

const layers: { id: SyncLayer; label: string; repo: string }[] = [
  { id: 'skill', label: 'skill', repo: 'agents' },
  { id: 'script', label: 'script', repo: 'mastra' },
  { id: 'agent', label: 'agent Mastra', repo: 'mastra' },
  { id: 'workflow', label: 'workflow', repo: 'mastra' },
  { id: 'anamnese', label: 'anamnese no app', repo: 'app' },
]

const cellCls: Record<CellState, string> = {
  ok: 'border-ok/30 bg-ok/10 text-ok',
  drift: 'border-bad/40 bg-bad/15 text-bad',
  missing: 'border-warn/30 bg-warn/10 text-warn',
  'n/a': 'border-transparent text-muted-foreground/50',
}
const cellIcon: Record<CellState, string> = { ok: '✓', drift: '≠', missing: '∅', 'n/a': '—' }

export function SyncPage() {
  const { data, loading, reload } = useApi(getSync)
  if (loading || !data) return <Loading />
  const red = data.checks.filter((c) => !c.ok).length

  return (
    <>
      <PageHeader
        title="Sync"
        subtitle={`anamnese do app ↔ zod do Mastra ↔ skills ↔ scripts ↔ formato dos cards · verificado ${ago(data.generatedAt)}`}
        actions={
          <>
            <Badge tone={red ? 'bad' : 'ok'}>{red ? `${red} drift(s)` : 'tudo sincronizado'}</Badge>
            <Btn onClick={reload}>↻ rodar checks</Btn>
          </>
        }
      />
      <div className="space-y-5">
        <Card title="Modalidade × camada" pad={false}>
          <table className="w-full table-fixed text-xs">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="w-56 px-4 py-2 font-medium">modalidade</th>
                {layers.map((l) => (
                  <th key={l.id} className="px-1.5 py-2 font-medium">
                    {l.label}
                    <div className="font-mono normal-case tracking-normal text-muted-foreground/70">{l.repo}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.matrix.map((row) => (
                <tr key={row.id} className="border-b border-border/50 last:border-0">
                  <td className="whitespace-nowrap px-4 py-1.5 text-sm">{row.label}</td>
                  {layers.map((l) => {
                    const c = row.cells[l.id]
                    return (
                      <td key={l.id} className="px-1.5 py-1.5">
                        <div title={[c.ref, c.note].filter(Boolean).join('\n')} className={cx('flex items-center gap-1.5 rounded border px-2 py-1', cellCls[c.state])}>
                          <span className="font-mono">{cellIcon[c.state]}</span>
                          <span className="truncate font-mono text-[10px] opacity-90">{c.ref ?? c.note ?? ''}</span>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-4 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
            {(Object.keys(cellIcon) as CellState[]).map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <span className={cx('rounded border px-1 font-mono', cellCls[s])}>{cellIcon[s]}</span> {s}
              </span>
            ))}
          </div>
        </Card>
        <div className="grid grid-cols-2 items-start gap-3">
          {data.checks.map((c) => (
            <CheckCard key={c.id} check={c} />
          ))}
        </div>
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
        <span className={cx('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold', c.ok ? 'bg-ok/20 text-ok' : 'bg-bad/20 text-bad')}>
          {c.ok ? '✓' : '✕'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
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
          {!c.ok && (
            <div className="mt-3 flex justify-end gap-2">
              {c.openWorkId && (
                <Btn size="sm" variant="ghost" onClick={() => navigate(`/works/${c.openWorkId}`)}>
                  já em {c.openWorkId} →
                </Btn>
              )}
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
            </div>
          )}
        </div>
      )}
    </div>
  )
}
