import { Btn, Card } from '~/components/ui'
import { ago, cx, pct } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { getValidation, revalidate } from './api'

export function ValidationPanel({ runId }: { runId: string }) {
  const { data: v, setData, error } = useApi(() => getValidation(runId), [runId])
  if (error && !v)
    return (
      <Card title="Validação">
        <div className="text-[13px] text-muted-foreground">indisponível: {error}</div>
      </Card>
    )
  if (!v) return <Card title="Validação">…</Card>
  const failed = v.expectations.filter((e) => !e.passed).length
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Validação
          <span className={cx('font-mono text-[13px]', failed ? 'text-warn' : 'text-ok')}>{pct(v.passRate)}</span>
        </span>
      }
      actions={
        <Btn size="sm" variant="ghost" onClick={async () => setData(await revalidate(runId))}>
          ↻ revalidar
        </Btn>
      }
    >
      <div className="mb-2 truncate font-mono text-xs text-muted-foreground" title={v.grader}>
        {v.grader} · {ago(v.ranAt)}
      </div>
      <ul className="space-y-1.5">
        {v.expectations.map((e) => (
          <li key={e.text} className="flex gap-2 text-[13px]">
            <span className={cx('mt-px font-bold', e.passed ? 'text-ok' : 'text-bad')}>{e.passed ? '✓' : '✕'}</span>
            <span className="min-w-0">
              <span className={e.passed ? 'text-foreground/90' : 'text-foreground'}>{e.text}</span>
              <span className={cx('block font-mono text-xs', e.passed ? 'text-muted-foreground' : 'text-bad/90')}>{e.evidence}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
