import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Badge, Btn, Card, Dot, Loading, PageHeader, Tabs } from '~/components/ui'
import { ago } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { listWorks } from './api'
import { kindMeta, statusMeta } from './meta'
import type { WorkStatus } from './types'

type Filter = 'all' | WorkStatus

export function WorksPage() {
  const { data, loading } = useApi(listWorks)
  const [filter, setFilter] = useState<Filter>('all')
  const rows = useMemo(() => (data ?? []).filter((w) => filter === 'all' || w.status === filter), [data, filter])
  const count = (s: WorkStatus) => (data ?? []).filter((w) => w.status === s).length

  return (
    <>
      <PageHeader
        title="Trabalhos"
        subtitle="O que está em andamento nos três repos — tudo em worktree, nada vai para deploy."
        actions={<Btn variant="primary">+ novo trabalho</Btn>}
      />
      <div className="mb-4 grid grid-cols-5 gap-3">
        {(Object.keys(statusMeta) as WorkStatus[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilter(filter === s ? 'all' : s)}
            className="rounded-lg border border-border bg-card px-4 py-3 text-left hover:border-primary/50"
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Dot tone={statusMeta[s].tone} pulse={statusMeta[s].pulse} /> {statusMeta[s].label}
            </div>
            <div className="mt-1 font-display text-2xl font-bold">{count(s)}</div>
          </button>
        ))}
      </div>
      <Card
        pad={false}
        title={`${rows.length} trabalho(s)`}
        actions={
          <Tabs<Filter>
            value={filter}
            onChange={setFilter}
            items={[{ value: 'all', label: 'todos' }, ...(Object.keys(statusMeta) as WorkStatus[]).map((s) => ({ value: s, label: s }))]}
          />
        }
      >
        {loading ? (
          <Loading />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">trabalho</th>
                <th className="px-2 py-2 font-medium">tipo</th>
                <th className="px-2 py-2 font-medium">repos</th>
                <th className="px-2 py-2 font-medium">status</th>
                <th className="px-2 py-2 font-medium">branch / plano kb</th>
                <th className="px-4 py-2 text-right font-medium">atualizado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className="max-w-[440px] px-4 py-3">
                    <Link to={`/works/${w.id}`} className="font-medium text-foreground hover:text-primary">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{w.id}</span>
                      {w.title}
                    </Link>
                    {w.lastMessage && <div className="mt-1 truncate text-xs text-muted-foreground">↳ {w.lastMessage}</div>}
                  </td>
                  <td className="px-2 py-3">
                    <Badge tone={kindMeta[w.kind].tone}>{kindMeta[w.kind].label}</Badge>
                  </td>
                  <td className="px-2 py-3">
                    <div className="flex gap-1">
                      {w.repos.map((r) => (
                        <Badge key={r}>{r}</Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-2 py-3">
                    <span className="inline-flex items-center gap-2 text-xs">
                      <Dot tone={statusMeta[w.status].tone} pulse={statusMeta[w.status].pulse} />
                      {statusMeta[w.status].label}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-xs">
                    <div className="font-mono text-foreground/90">{w.branch}</div>
                    <div className="mt-0.5 text-muted-foreground">
                      {w.plan.vault}/{w.plan.id} · {w.plan.tasksDone}/{w.plan.tasksTotal}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-muted-foreground">{ago(w.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
