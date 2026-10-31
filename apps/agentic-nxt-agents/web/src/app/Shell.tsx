import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useMatches } from 'react-router'
import { Badge } from '~/components/ui'
import { cx } from '~/lib/format'
import { isMock, onApiError, type ApiErrorEvent } from '~/lib/http'
import { REPOS } from '~/lib/types'

export type NavItem = { to: string; label: string; icon: string; hint?: string; group?: string; end?: boolean }

export function Shell({ nav }: { nav: NavItem[] }) {
  const mock = isMock()
  // rota `handle: { bare: true }` (ex.: iframe dos cards de um worktree): só o conteúdo
  const bare = useMatches().some((m) => (m.handle as { bare?: boolean } | undefined)?.bare)
  // celular (< md): o menu lateral vira gaveta aberta pelo ☰ do topo
  const [menu, setMenu] = useState(false)
  const { pathname, search } = useLocation()
  useEffect(() => setMenu(false), [pathname, search])
  if (bare) return <Outlet />
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-[var(--brand-bg-alt)] px-4 py-2.5 md:hidden">
        <button type="button" aria-label="abrir menu" onClick={() => setMenu(true)} className="flex size-9 items-center justify-center rounded-md border border-border text-lg">
          ☰
        </button>
        <div className="font-display text-lg font-bold leading-none">
          agentic<span className="text-primary">·</span>nxt
        </div>
        {mock ? <Badge tone="warn">mock</Badge> : <Badge tone="ok">real</Badge>}
      </header>
      {menu && <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setMenu(false)} />}
      <aside
        className={cx(
          'top-0 h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-[var(--brand-bg-alt)] md:sticky md:flex md:w-56',
          menu ? 'fixed left-0 z-50 flex' : 'hidden',
        )}
      >
        <div className="px-4 pt-5 pb-4">
          <div className="font-display text-xl font-bold leading-none">
            agentic<span className="text-primary">·</span>nxt
          </div>
          <div className="mt-1 text-[13px] text-muted-foreground">agents de geração de treino</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-2">
          {nav.map((n, i) => (
            <div key={n.to}>
              {n.group && nav[i - 1]?.group !== n.group && <div className="mt-3 mb-1 px-2.5 text-xs uppercase tracking-wider text-muted-foreground">{n.group}</div>}
              {!n.group && nav[i - 1]?.group && <div className="mt-3" />}
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[15px] transition-colors',
                    isActive ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                <span className="w-4 text-center text-[13px]">{n.icon}</span>
                <span className="flex-1">{n.label}</span>
                {n.hint && <span className="text-xs text-muted-foreground">{n.hint}</span>}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="mt-auto space-y-3 border-t border-border p-4 text-[13px] text-muted-foreground">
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
            {mock ? <Badge tone="warn">mock (explícito)</Badge> : <Badge tone="ok">real</Badge>}
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-4 md:px-8 md:py-6">
        <Outlet />
      </main>
      <ApiErrorToasts />
    </div>
  )
}

/** Falha da API (5xx, rede, resposta não-JSON): aviso visível — nunca cai no mock. */
function ApiErrorToasts() {
  const [items, setItems] = useState<ApiErrorEvent[]>([])
  useEffect(
    () =>
      onApiError((e) =>
        setItems((xs) => (xs.some((x) => x.message === e.message) ? xs : [...xs.slice(-3), e])),
      ),
    [],
  )
  if (!items.length) return null
  return (
    <div role="alert" className="fixed right-4 bottom-4 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      {items.map((e) => (
        <div key={e.id} className="flex items-start gap-3 rounded-md border border-bad/40 bg-[var(--brand-bg-alt)] px-3 py-2.5 text-[13px] shadow-xl shadow-black/40">
          <span className="mt-px font-bold text-bad">✕</span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-bad">{e.status ? `Falha na API (${e.status})` : 'API fora do ar'}</div>
            <div className="break-words text-foreground/90">{e.message}</div>
          </div>
          <button type="button" onClick={() => setItems((xs) => xs.filter((x) => x.id !== e.id))} className="text-muted-foreground hover:text-foreground" aria-label="fechar">
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
