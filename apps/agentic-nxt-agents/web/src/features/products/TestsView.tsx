import { Link } from 'react-router'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card } from '~/components/ui'
import { cx, pct } from '~/lib/format'
import type { ProductId } from '~/lib/types'
import type { TestRow } from './types'

const verdict = (r: TestRow) => {
  if (!r.work) return null
  const d = r.work.score - r.main.score
  return d > 0.005 ? { label: 'melhorou', tone: 'ok' as const, d } : d < -0.005 ? { label: 'piorou', tone: 'bad' as const, d } : { label: 'igual', tone: 'muted' as const, d }
}

export function TestsView({ product, rows }: { product: ProductId; rows: TestRow[] }) {
  const ask = useAsk()
  const workId = rows.find((r) => r.work)?.work?.workId
  const vs = rows.map(verdict).filter(Boolean) as NonNullable<ReturnType<typeof verdict>>[]
  const count = (l: string) => vs.filter((v) => v.label === l).length
  return (
    <Card
      pad={false}
      title={workId ? `Cenários: no ar (main) × trabalho ${workId}` : 'Cenários: no ar (main)'}
      actions={
        <>
          {workId && (
            <span className="mr-2 flex gap-1.5 text-xs">
              <Badge tone="ok">{count('melhorou')} melhorou</Badge>
              <Badge tone="bad">{count('piorou')} piorou</Badge>
              <Badge>{count('igual')} igual</Badge>
            </span>
          )}
          <Btn size="sm">+ cenário</Btn>
          <Btn size="sm" variant="primary">
            gerar todos {workId ? '(main + trabalho)' : ''}
          </Btn>
        </>
      }
    >
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-4 py-2 font-medium">cenário (respostas da anamnese)</th>
            <th className="px-2 py-2 text-right font-medium">no ar</th>
            {workId && <th className="px-2 py-2 text-right font-medium">{workId}</th>}
            {workId && <th className="px-2 py-2 font-medium">resultado</th>}
            <th className="px-4 py-2 text-right font-medium" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const v = verdict(r)
            return (
              <tr key={r.scenario.id} className={cx('border-b border-border/60 last:border-0', v?.label === 'piorou' && 'bg-bad/5')}>
                <td className="px-4 py-2.5">{r.scenario.label}</td>
                <td className="px-2 py-2.5 text-right font-mono text-xs">
                  <Link to={`/runs/${r.main.runId}`} className="hover:text-primary">
                    {pct(r.main.score)}
                  </Link>
                </td>
                {workId && (
                  <td className="px-2 py-2.5 text-right font-mono text-xs">
                    {r.work ? (
                      <Link to={`/runs/${r.work.runId}`} className="hover:text-primary">
                        {pct(r.work.score)}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                {workId && (
                  <td className="px-2 py-2.5">
                    {v && (
                      <Badge tone={v.tone}>
                        {v.label === 'melhorou' ? '▲' : v.label === 'piorou' ? '▼' : '='} {v.label}
                        {v.label !== 'igual' && ` ${v.d > 0 ? '+' : '−'}${Math.abs(Math.round(v.d * 100))}`}
                      </Badge>
                    )}
                  </td>
                )}
                <td className="px-4 py-2.5 text-right">
                  <div className="flex justify-end gap-1.5">
                    <Link to={`/runs/${r.work?.runId ?? r.main.runId}`}>
                      <Btn size="sm" variant="ghost">
                        {r.work ? 'comparar lado a lado' : 'ver treino'}
                      </Btn>
                    </Link>
                    {v?.label === 'piorou' && (
                      <Btn size="sm" variant="danger" onClick={() => ask({ product, workId, about: r.scenario.label, draft: `O cenário “${r.scenario.label}” piorou no ${workId}. Investigar e corrigir.` })}>
                        pedir correção
                      </Btn>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}
