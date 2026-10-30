import { useSyncExternalStore } from 'react'
import { NavLink, Outlet } from 'react-router'
import { Badge } from '~/components/ui'
import { cx } from '~/lib/format'
import { isMock, onMockChange } from '~/lib/http'
import { REPOS } from '~/lib/types'

export type NavItem = { to: string; label: string; icon: string; hint?: string; group?: string; end?: boolean }

export function Shell({ nav }: { nav: NavItem[] }) {
  const mock = useSyncExternalStore(onMockChange, isMock)
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-border bg-[var(--brand-bg-alt)]">
        <div className="px-4 pt-5 pb-4">
          <div className="font-display text-lg font-bold leading-none">
            agentic<span className="text-primary">·</span>nxt
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">agents de geração de treino</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-2">
          {nav.map((n, i) => (
            <div key={n.to}>
              {n.group && nav[i - 1]?.group !== n.group && <div className="mt-3 mb-1 px-2.5 text-[10px] uppercase tracking-wider text-muted-foreground">{n.group}</div>}
              {!n.group && nav[i - 1]?.group && <div className="mt-3" />}
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors',
                    isActive ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                <span className="w-4 text-center text-xs">{n.icon}</span>
                <span className="flex-1">{n.label}</span>
                {n.hint && <span className="text-[10px] text-muted-foreground">{n.hint}</span>}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="mt-auto space-y-3 border-t border-border p-4 text-[11px] text-muted-foreground">
          <div className="rounded-md border border-bad/30 bg-bad/10 px-2 py-1.5 text-bad">
            ⛔ deploy bloqueado — só <span className="font-mono">wtree</span>
          </div>
          <div className="rounded-md border border-border px-2 py-1.5">
            <span className="text-ok">●</span> <b className="text-foreground">no ar</b> = main · <span className="text-warn">🔧</span> <b className="text-foreground">em andamento</b> = worktree
          </div>
          <div className="space-y-1">
            {Object.entries(REPOS).map(([k, r]) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <span className="font-mono text-foreground/80">{k}</span>
                <span className="truncate">{r.label}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <span>api</span>
            {mock ? <Badge tone="warn">mock</Badge> : <Badge tone="ok">:4748</Badge>}
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-6">
        <Outlet />
      </main>
    </div>
  )
}
