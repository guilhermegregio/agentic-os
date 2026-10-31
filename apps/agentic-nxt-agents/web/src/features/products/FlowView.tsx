// Visualização do workflow do Mastra (com n8n antes e cards do app depois).
// "Simular" percorre o fluxo com as respostas de um cenário e destaca o caminho:
// qual script de nível roda, se aquecimento/mobilidade entram, etc.
import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { Badge, Card } from '~/components/ui'
import { cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { pickBranch, runsNode } from './simulate'
import type { Flow, FlowNode, Scenario } from './types'

const kindMeta: Record<FlowNode['kind'], { icon: string; tag: string; cls: string }> = {
  app: { icon: '📱', tag: 'app', cls: 'border-info/40' },
  n8n: { icon: '⏱', tag: 'n8n', cls: 'border-warn/40' },
  step: { icon: '⚙', tag: 'mastra', cls: 'border-accent/40' },
  branch: { icon: '⑂', tag: 'mastra · escolhe', cls: 'border-accent/40' },
  addon: { icon: '＋', tag: 'mastra · opcional', cls: 'border-accent/40' },
  output: { icon: '⇩', tag: 'mastra', cls: 'border-accent/40' },
}

const summarize = (s: Scenario) =>
  [
    ...Object.entries(s.answers).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('+') : v}`),
    s.flags.includeWarmup && 'aquecimento',
    s.flags.includeMobility && `mobilidade ${s.flags.mobilityMinutes ?? 10}min`,
  ].filter(Boolean) as string[]

export function FlowView({ flow, scenarios }: { flow: Flow; scenarios: Scenario[] }) {
  const [sid, setSid] = useState(scenarios.find((s) => s.flags.includeWarmup && s.flags.includeMobility)?.id ?? scenarios[0]?.id)
  const s = scenarios.find((x) => x.id === sid) ?? scenarios[0]

  // caminho percorrido (para o "breadcrumb" do topo)
  const path = flow.nodes
    .filter((n) => n.kind !== 'app' && n.kind !== 'n8n')
    .map((n) => {
      const ran = runsNode(n, s)
      const b = n.branches ? pickBranch(n, s) : undefined
      return { id: n.id, label: b ? b.target : n.tech.split(' · ')[0], ran }
    })

  return (
    <div className="space-y-4">
      <Card
        title={
          <span>
            Workflow <span className="font-mono text-primary">{flow.workflow}</span>
          </span>
        }
        actions={<span className="text-[13px] text-muted-foreground">disparado por {flow.trigger}</span>}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-muted-foreground">Simular com o cenário</span>
          <select value={sid} onChange={(e) => setSid(e.target.value)} className="h-8 min-w-0 max-w-full rounded-md border border-input bg-secondary px-2 text-[15px]">
            {scenarios.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {summarize(s).map((t) => (
              <span key={t} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-md bg-background/60 p-3">
          <span className="mr-1 text-[13px] uppercase tracking-wider text-muted-foreground">caminho</span>
          {path.map((p, i) => (
            <Fragment key={p.id}>
              {i > 0 && <span className="text-muted-foreground">›</span>}
              <span className={cx('rounded border px-2 py-1 font-mono text-[13px]', p.ran ? 'border-primary/50 bg-primary/10 text-primary' : 'border-dashed border-border text-muted-foreground line-through')}>{p.label}</span>
            </Fragment>
          ))}
        </div>
        {flow.note && <p className="mt-2 text-[13px] text-muted-foreground">ℹ {flow.note}</p>}
      </Card>

      <ol className="relative space-y-2 pl-6">
        <span className="absolute top-3 bottom-3 left-[11px] w-px bg-border" />
        {flow.nodes.map((n) => {
          const ran = runsNode(n, s)
          const chosen = n.branches ? pickBranch(n, s) : undefined
          const m = kindMeta[n.kind]
          return (
            <li key={n.id} className="relative">
              <span className={cx('absolute top-3.5 -left-6 flex size-6 items-center justify-center rounded-full border bg-card text-[13px]', ran ? 'border-primary text-primary' : 'border-border text-muted-foreground')}>{m.icon}</span>
              <div className={cx('rounded-lg border bg-card px-4 py-3', ran ? m.cls : 'border-dashed border-border opacity-50')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{n.label}</span>
                  <Badge>{m.tag}</Badge>
                  {n.repo && <span className="font-mono text-xs text-muted-foreground">{REPOS[n.repo].label}</span>}
                  {n.onlyIf && <Badge tone={ran ? 'ok' : 'muted'}>{ran ? 'ligado neste cenário' : 'desligado neste cenário'}</Badge>}
                  {n.touchedBy?.map((w) => (
                    <Link key={w} to={`/works/${w}`}>
                      <Badge tone="warn">🔧 em alteração · {w}</Badge>
                    </Link>
                  ))}
                </div>
                {n.description && <p className="mt-0.5 text-[13px] text-muted-foreground">{n.description}</p>}
                <details className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer select-none">referência técnica</summary>
                  <span className="break-all font-mono">{n.tech}</span>
                </details>
                {n.branches && (
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {n.branches.map((b) => {
                      const on = b === chosen
                      return (
                        <div key={b.target} className={cx('rounded border px-2.5 py-1.5 text-[13px]', on ? 'border-primary bg-primary/15' : 'border-border opacity-60')}>
                          <div className={cx('flex items-center gap-1.5', on ? 'font-semibold text-primary' : 'text-foreground/80')}>
                            {on && '▶'} {b.label}
                            {b.touchedBy?.map((w) => (
                              <Badge key={w} tone="warn" className="ml-auto">
                                {w}
                              </Badge>
                            ))}
                          </div>
                          <div className="break-all font-mono text-xs text-muted-foreground">{b.target}</div>
                          <div className="break-words font-mono text-xs text-muted-foreground/70">
                            {Object.entries(b.when)
                              .map(([k, v]) => `${k} ∈ ${v.join('|')}`)
                              .join(' e ')}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
