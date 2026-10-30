import { useMemo, useState } from 'react'
import { Tabs } from '~/components/ui'
import { cx } from '~/lib/format'
import type { Run } from '~/lib/types'
import { diffLines, foldEqual } from './diff'
import { sliceDay } from './markdown'

type Scope = 'day' | 'week'

/** Diff do markdown entre dois runs (o do dia aberto ou a semana inteira). */
export function ComparePane({ a, b, sessionDay }: { a: Run; b: Run; sessionDay: number }) {
  const [scope, setScope] = useState<Scope>('day')
  const [all, setAll] = useState(false)
  const lines = useMemo(
    () => (scope === 'day' ? diffLines(sliceDay(a.markdown, sessionDay), sliceDay(b.markdown, sessionDay)) : diffLines(a.markdown, b.markdown)),
    [a.markdown, b.markdown, scope, sessionDay],
  )
  const removed = lines.filter((l) => l.op === '-').length
  const added = lines.filter((l) => l.op === '+').length
  const shown = all ? lines : foldEqual(lines)

  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-muted-foreground">
        <span>
          <span className="font-mono text-bad">− {a.id}</span> · <span className="font-mono text-ok">+ {b.id}</span> · seed {a.seed}
          {a.seed === b.seed ? ' (mesma)' : ` ≠ ${b.seed}`}
        </span>
        <span className="flex items-center gap-2">
          <span className={removed + added ? 'text-warn' : 'text-ok'}>{removed + added ? `−${removed} +${added} linha(s)` : 'markdown idêntico'}</span>
          <Tabs<Scope> value={scope} onChange={setScope} items={[{ value: 'day', label: 'dia' }, { value: 'week', label: 'semana' }]} />
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> tudo
          </label>
        </span>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap py-2 font-mono text-[12px] leading-relaxed">
        {shown.map((l, k) =>
          l.op === '…' ? (
            <div key={k} className="px-4 text-[10px] text-muted-foreground">
              ⋯ {l.count} linha(s) iguais
            </div>
          ) : (
            <div
              key={k}
              className={cx(
                'grid grid-cols-[2.5rem_2.5rem_1rem_minmax(0,1fr)] px-2',
                l.op === '-' && 'bg-bad/10 text-bad',
                l.op === '+' && 'bg-ok/10 text-ok',
                l.op === '=' && 'text-foreground/80',
              )}
            >
              <span className="select-none pr-2 text-right text-muted-foreground/60">{l.a ?? ''}</span>
              <span className="select-none pr-2 text-right text-muted-foreground/60">{l.b ?? ''}</span>
              <span className="select-none">{l.op === '=' ? ' ' : l.op}</span>
              <span className="min-h-[1.2em]">{l.text}</span>
            </div>
          ),
        )}
      </pre>
    </div>
  )
}
