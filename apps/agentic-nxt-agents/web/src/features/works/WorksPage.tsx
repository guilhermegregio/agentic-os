import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AskBtn } from '~/components/Assistant'
import { Badge, Card, Dot, Loading, PageHeader, Tabs } from '~/components/ui'
import { ago } from '~/lib/format'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { listShipQueue, listWorks } from './api'
import { kindMeta, statusMeta } from './meta'
import { ShipQueue } from './ShipQueue'
import type { Work } from './types'
import { WorkStepChip } from './WorkStepChip'

type Filter = 'all' | 'you' | 'doing' | 'ship' | 'live'
const filters: Record<Filter, { label: string; test: (w: Work) => boolean }> = {
  all: { label: 'todos', test: () => true },
  you: { label: 'precisa de você', test: (w) => w.status === 'waiting-human' || w.status === 'ready-to-validate' },
  doing: { label: 'em andamento', test: (w) => w.step <= 5 },
  ship: { label: 'pronto p/ produção', test: (w) => w.status === 'ready-to-ship' },
  live: { label: 'no ar', test: (w) => w.status === 'published' },
}

export function WorksPage() {
  const { data, loading, reload } = useApi(listWorks)
  const { data: ship } = useApi(listShipQueue)
  const [filter, setFilter] = useState<Filter>('all')
  const rows = useMemo(() => (data ?? []).filter(filters[filter].test).sort((a, b) => a.step - b.step), [data, filter])

  return (
    <>
      <PageHeader
        title="Trabalhos"
        subtitle="Cada pedido vira um trabalho numa cópia separada (worktree). Só entra no ar quando você valida e mergeia."
        actions={
          <AskBtn variant="primary" ctx={{}}>
            + novo pedido
          </AskBtn>
        }
      />
      <div className="space-y-5">
        <ShipQueue works={ship ?? []} onChange={reload} />
        <Card
          pad={false}
          title={`${rows.length} trabalho(s)`}
          actions={
            <Tabs<Filter>
              value={filter}
              onChange={setFilter}
              items={(Object.keys(filters) as Filter[]).map((f) => ({ value: f, label: `${filters[f].label} (${(data ?? []).filter(filters[f].test).length})` }))}
            />
          }
        >
          {loading ? (
            <Loading />
          ) : (
            <table className="w-full text-[15px] max-md:table-fixed">
              <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">trabalho</th>
                  <th className="px-2 py-2 font-medium max-md:hidden">produto</th>
                  <th className="px-2 py-2 font-medium max-md:hidden">passo</th>
                  <th className="px-2 py-2 font-medium max-md:hidden">situação</th>
                  <th className="px-4 py-2 text-right font-medium max-md:hidden">atualizado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((w) => (
                  <tr key={w.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                    <td className="max-w-[520px] px-4 py-3">
                      <Link to={`/works/${w.id}`} className="font-medium text-foreground hover:text-primary">
                        <span className="mr-2 font-mono text-[13px] text-muted-foreground">{w.id}</span>
                        {w.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                        <Badge tone={kindMeta[w.kind].tone}>{kindMeta[w.kind].label}</Badge>
                        {w.repos.map((r) => (
                          <Badge key={r}>{r}</Badge>
                        ))}
                        <span className="min-w-0 break-all font-mono">{w.branch}</span>
                      </div>
                      {w.lastMessage && <div className="mt-1 truncate text-[13px] text-muted-foreground">↳ {w.lastMessage}</div>}
                      <div className="mt-2 flex items-center justify-between gap-3 md:hidden">
                        <span className="inline-flex items-center gap-2 text-[13px]">
                          <Dot tone={statusMeta[w.status].tone} pulse={statusMeta[w.status].pulse} />
                          {statusMeta[w.status].label}
                        </span>
                        <WorkStepChip step={w.step} className="w-36" />
                      </div>
                    </td>
                    <td className="px-2 py-3 text-[13px] whitespace-nowrap max-md:hidden">
                      {PRODUCTS[w.product].icon} {PRODUCTS[w.product].short}
                    </td>
                    <td className="px-2 py-3 max-md:hidden">
                      <WorkStepChip step={w.step} />
                    </td>
                    <td className="px-2 py-3 max-md:hidden">
                      <span className="inline-flex items-center gap-2 text-[13px] whitespace-nowrap" title={w.status}>
                        <Dot tone={statusMeta[w.status].tone} pulse={statusMeta[w.status].pulse} />
                        {statusMeta[w.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-[13px] text-muted-foreground max-md:hidden">{ago(w.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  )
}
