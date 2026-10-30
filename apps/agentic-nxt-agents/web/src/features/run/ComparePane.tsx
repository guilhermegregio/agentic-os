import { cx } from '~/lib/format'
import type { PlanExercise, Run } from '~/lib/types'

type Section = 'warmup' | 'workouts' | 'mobility'

const line = (e: PlanExercise) => `${e.sets}x${e.reps}${e.rer ? ` · RIR ${e.rer}` : ''}${e.rest ? ` · ${e.rest}` : ''}`

/** Diff por posição dos exercícios do mesmo dia/seção entre dois runs. */
export function ComparePane({ a, b, sessionDay, section }: { a: Run; b: Run; sessionDay: number; section: Section }) {
  const pick = (r: Run) => (r.json[section] ?? []).find((w) => w.sessionDay === sessionDay)?.exercises ?? []
  const ea = pick(a)
  const eb = pick(b)
  const n = Math.max(ea.length, eb.length)
  const changed = Array.from({ length: n }, (_, i) => ea[i]?.name !== eb[i]?.name || (ea[i] && eb[i] && line(ea[i]) !== line(eb[i]))).filter(Boolean).length

  return (
    <div className="h-full overflow-auto p-4 text-xs">
      <div className="mb-3 flex items-center justify-between text-muted-foreground">
        <span>
          <span className="font-mono text-foreground">{a.id}</span> × <span className="font-mono text-foreground">{b.id}</span> · seed {a.seed}
          {a.seed === b.seed ? ' (mesma)' : ` ≠ ${b.seed}`}
        </span>
        <span className={changed ? 'text-warn' : 'text-ok'}>{changed} diferença(s)</span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        <div className="font-medium text-muted-foreground">{a.target.id}</div>
        <div className="font-medium text-muted-foreground">{b.target.id}</div>
        {Array.from({ length: n }, (_, i) => {
          const x = ea[i]
          const y = eb[i]
          const diffName = x?.name !== y?.name
          const diffPres = !diffName && x && y && line(x) !== line(y)
          const cls = diffName ? 'border-warn/40 bg-warn/10' : diffPres ? 'border-info/40 bg-info/10' : 'border-border'
          return [x, y].map((e, k) => (
            <div key={`${i}-${k}`} className={cx('rounded border px-2 py-1.5', cls)}>
              {e ? (
                <>
                  <div className="text-foreground">{e.name}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {e.blockId ? `${e.blockId} · ` : ''}
                    {line(e)}
                  </div>
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          ))
        })}
      </div>
    </div>
  )
}
