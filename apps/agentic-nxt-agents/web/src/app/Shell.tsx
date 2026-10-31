import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatches } from 'react-router'
import { RoleBadge, RoleSwitcher, useAccess } from '~/components/access'
import { Badge } from '~/components/ui'
import type { Capability } from '~/lib/access'
import { cx } from '~/lib/format'
import { isMock, onApiError, type ApiErrorEvent } from '~/lib/http'
import { REPOS } from '~/lib/types'

export type NavItem = { to: string; label: string; icon: string; hint?: string; group?: string; end?: boolean; cap?: Capability }

/** Barra inferior do celular (≤ md): o resto do menu fica na gaveta. */
const BOTTOM: { to: string; label: string; icon: string; end?: boolean }[] = [
  { to: '/', label: 'Início', icon: '⌂', end: true },
  { to: '/works', label: 'Trabalhos', icon: '◧' },
  { to: '/lab', label: 'Testar', icon: '⚗' },
  { to: '/runs/latest', label: 'Run', icon: '▶' },
]

export function Shell({ nav: all }: { nav: NavItem[] }) {
  const { can } = useAccess()
  const [drawer, setDrawer] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => setDrawer(false), [pathname])
  // rota `handle: { bare: true }` (ex.: iframe dos cards de um worktree, Entrar): só o conteúdo
  const bare = useMatches().some((m) => (m.handle as { bare?: boolean } | undefined)?.bare)
  if (bare) return <Outlet />
  const nav = all.filter((n) => !n.cap || can(n.cap))
  return (
    <div className="app-shell min-h-screen md:flex">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col overflow-y-auto border-r border-border bg-[var(--brand-bg-alt)] md:flex">
        <Brand />
        <NavList nav={nav} />
        <MenuFooter />
      </aside>

      <MobileTopBar onMenu={() => setDrawer(true)} />

      <main className="min-w-0 flex-1 px-4 pt-4 pb-28 md:px-8 md:py-6">
        <Outlet />
      </main>

      <BottomBar onMenu={() => setDrawer(true)} />
      {drawer && <Drawer nav={nav} onClose={() => setDrawer(false)} />}
      <ApiErrorToasts />
    </div>
  )
}

function Brand() {
  return (
    <div className="px-4 pt-5 pb-4">
      <div className="font-display text-xl font-bold leading-none">
        agentic<span className="text-primary">·</span>nxt
      </div>
      <div className="mt-1 text-[13px] text-muted-foreground">agents de geração de treino</div>
    </div>
  )
}

function NavList({ nav }: { nav: NavItem[] }) {
  return (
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
  )
}

/** Rodapé do menu: selo do papel (quem está usando), legenda e a regra de publicar. */
function MenuFooter() {
  const mock = isMock()
  const { me, can, signOut } = useAccess()
  return (
    <div className="mt-auto space-y-3 border-t border-border p-4 text-[13px] text-muted-foreground">
      <div className="rounded-md border border-border bg-background/40 px-2.5 py-2" data-testid="role-seal">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium text-foreground">{me.name}</span>
          <RoleBadge role={me.role} caps={me.caps.length} />
        </div>
        <div className="mt-0.5 truncate font-mono text-[12px]">{me.device}</div>
        <button type="button" onClick={signOut} className="mt-1 inline-block text-[12px] text-primary hover:underline">
          trocar de acesso / sair
        </button>
      </div>
      <RoleSwitcher />
      <div className="rounded-md border border-border px-2 py-1.5">
        <span className="text-ok">●</span> <b className="text-foreground">no ar</b> = main · <span className="text-warn">🔧</span> <b className="text-foreground">em andamento</b> = worktree
      </div>
      {can('deploy') ? (
        <div className="rounded-md border border-accent/40 bg-accent/10 px-2 py-1.5 text-accent">🚀 publicar: só você, pela receita (o assistente nunca publica)</div>
      ) : (
        <div className="rounded-md border border-bad/30 bg-bad/10 px-2 py-1.5 text-bad">⛔ deploy bloqueado — só <span className="font-mono">wtree</span>
          <span className="block text-[12px] opacity-80">publicar: só admin (o assistente nunca publica)</span>
        </div>
      )}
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
  )
}

function MobileTopBar({ onMenu }: { onMenu: () => void }) {
  const { me } = useAccess()
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-border bg-[var(--brand-bg-alt)]/95 px-4 backdrop-blur md:hidden">
      <Link to="/" className="font-display text-lg font-bold leading-none">
        agentic<span className="text-primary">·</span>nxt
      </Link>
      <button type="button" onClick={onMenu} className="flex items-center gap-2" aria-label="abrir menu">
        {isMock() && <Badge tone="warn">mock</Badge>}
        <RoleBadge role={me.role} caps={me.caps.length} />
      </button>
    </header>
  )
}

function BottomBar({ onMenu }: { onMenu: () => void }) {
  return (
    <nav aria-label="navegação principal" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-[var(--brand-bg-alt)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {BOTTOM.map((b) => (
        <NavLink
          key={b.to}
          to={b.to}
          end={b.end}
          className={({ isActive }) => cx('flex h-14 flex-col items-center justify-center gap-0.5 text-[12px]', isActive ? 'text-primary' : 'text-muted-foreground')}
        >
          <span className="text-[17px] leading-none">{b.icon}</span>
          {b.label}
        </NavLink>
      ))}
      <button type="button" onClick={onMenu} className="flex h-14 flex-col items-center justify-center gap-0.5 text-[12px] text-muted-foreground">
        <span className="text-[17px] leading-none">☰</span>
        Menu
      </button>
    </nav>
  )
}

/** Gaveta do celular: o menu completo (produtos, qualidade, acessos…) + rodapé. */
function Drawer({ nav, onClose }: { nav: NavItem[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex bg-black/60 md:hidden" onClick={onClose}>
      <aside role="dialog" aria-label="menu" className="flex h-full w-[86%] max-w-80 flex-col overflow-y-auto border-r border-border bg-[var(--brand-bg-alt)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between pr-2">
          <Brand />
          <button type="button" onClick={onClose} className="mt-3 px-3 py-2 text-xl text-muted-foreground" aria-label="fechar menu">
            ×
          </button>
        </div>
        <NavList nav={nav} />
        <MenuFooter />
      </aside>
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
    <div role="alert" className="fixed right-4 bottom-20 left-4 z-50 flex flex-col gap-2 md:bottom-4 md:left-auto md:w-[380px]">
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
