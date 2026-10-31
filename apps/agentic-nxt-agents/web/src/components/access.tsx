// Sessão de acesso + travas de UI.
// - Real: `GET /api/access/me` com o token do aparelho (ou nenhum: loopback). 401 →
//   Entrar (também quando o token é revogado no meio do uso: qualquer 401 depois).
//   Servidor sem `/api/access/*` (o do e2e, montado à mão) → loopback = operador.
// - Mock: o papel vem do seletor (`nxtag:role` na aba, `?role=` na URL).
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { CAP_LABEL, denyText, isCapability, isRole, ROLE_CAPS, ROLE_META, ROLES, type Capability, type Role } from '~/lib/access'
import { cx } from '~/lib/format'
import { clearToken, isMock, onUnauthorized, request, setToken, type Unauthorized } from '~/lib/http'
import { Badge, Btn } from './ui'

const ROLE_KEY = 'nxtag:role'

/** `role: null` = avulso (capacidades escolhidas uma a uma). */
export type Identity = { name: string; device: string; role: Role | null; caps: Capability[]; via: 'token' | 'loopback' | 'env' | 'mock' }

/** `principal` do `/api/access/me` e do `/api/access/login`. */
export type Principal = { id: string; name: string; role: string | null; caps: string[]; via: 'token' | 'loopback' | 'env'; device?: string | null; ip?: string | null }

/** Quem é quem no mock (um token por papel). */
export const MOCK_PEOPLE: Record<Role, { name: string; device: string }> = {
  admin: { name: 'Guilherme', device: 'gregio-asus · 100.88.12.4' },
  operador: { name: 'Rafa', device: 'rafa-mbp · 100.88.40.2' },
  validador: { name: 'Coach Ana', device: 'pixel-ana · 100.88.51.7' },
  leitura: { name: 'Diretoria', device: 'ipad-diretoria · 100.88.60.3' },
}

function initialRole(): Role {
  if (!isMock() || typeof window === 'undefined') return 'admin'
  const q = new URLSearchParams(window.location.search).get('role')
  if (isRole(q)) sessionStorage.setItem(ROLE_KEY, q)
  const saved = sessionStorage.getItem(ROLE_KEY)
  return isRole(saved) ? saved : 'admin'
}

const mockIdentity = (role: Role): Identity => ({ ...MOCK_PEOPLE[role], role, caps: ROLE_CAPS[role], via: 'mock' })

/** Loopback sem token (padrão do server): operador, sem deploy nem acessos. */
const LOOPBACK: Identity = { name: 'esta máquina', device: 'loopback · sem token', role: 'operador', caps: ROLE_CAPS.operador, via: 'loopback' }

export function identityOf(p: Principal): Identity {
  const role = isRole(p.role) ? p.role : null
  const caps = p.caps.filter(isCapability)
  if (p.via === 'loopback') return { ...LOOPBACK, role, caps }
  const where = [p.device, p.ip].filter(Boolean).join(' · ')
  return { name: p.via === 'env' ? 'env (NXTAG_TOKEN)' : p.name, device: where || 'este aparelho', role, caps, via: p.via }
}

/** `ready`: há acesso; `anon`: precisa entrar (401). */
type Status = 'loading' | 'ready' | 'anon'

type Access = {
  me: Identity
  status: Status
  can: (cap: Capability) => boolean
  mock: boolean
  /** Mock: troca o papel da aba. */
  setRole: (r: Role) => void
  /** Entrou: guarda o token neste aparelho e passa a valer o principal. */
  signIn: (token: string, p: Principal) => void
  /** "trocar de acesso / sair": apaga o token do aparelho e vai para Entrar. */
  signOut: () => void
  /** Por que caiu para Entrar (token revogado/vencido no meio do uso). */
  kicked: Unauthorized | null
}

const Ctx = createContext<Access>({
  me: mockIdentity('admin'),
  status: 'ready',
  can: () => true,
  mock: false,
  setRole: () => {},
  signIn: () => {},
  signOut: () => {},
  kicked: null,
})

const LOGIN_PATH = '/entrar'

export function AccessProvider({ children }: { children: ReactNode }) {
  const mock = isMock()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [role, setRoleState] = useState<Role>(initialRole)
  const [real, setReal] = useState<Identity | null>(null)
  const [status, setStatus] = useState<Status>(mock ? 'ready' : 'loading')
  const [kicked, setKicked] = useState<Unauthorized | null>(null)

  // quem sou eu (uma vez por load; depois, cada 401 derruba)
  useEffect(() => {
    if (mock) return
    let alive = true
    request<{ principal: Principal }>('/api/access/me', () => ({ principal: { id: 'loopback', name: 'loopback', role: 'operador', caps: ROLE_CAPS.operador, via: 'loopback' as const } }))
      .then((r) => {
        if (!alive) return
        setReal(identityOf(r.principal))
        setStatus('ready')
      })
      .catch((e: unknown) => {
        if (!alive) return
        const st = (e as { status?: number }).status
        if (st === 401) return setStatus('anon')
        // servidor sem `/api/access/*` (e2e) ou API fora do ar: vale o loopback (a API decide)
        setReal(LOOPBACK)
        setStatus('ready')
      })
    return () => {
      alive = false
    }
  }, [mock])

  // 401 em qualquer chamada: o acesso não vale mais → Entrar, com o motivo
  useEffect(() => {
    if (mock) return
    return onUnauthorized((e) => {
      if (e.code === 'revoked' || e.code === 'expired' || e.code === 'invalid_token') clearToken()
      setKicked(e.code === 'unauthenticated' ? null : e)
      setReal(null)
      setStatus('anon')
    })
  }, [mock])

  useEffect(() => {
    if (status === 'anon' && pathname !== LOGIN_PATH) navigate(LOGIN_PATH, { replace: true })
  }, [status, pathname, navigate])

  const setRole = (r: Role) => {
    sessionStorage.setItem(ROLE_KEY, r)
    setRoleState(r)
  }
  const signIn = (token: string, p: Principal) => {
    if (mock) {
      if (isRole(p.role)) setRole(p.role)
      return
    }
    setToken(token)
    setKicked(null)
    setReal(identityOf(p))
    setStatus('ready')
  }
  const signOut = () => {
    clearToken()
    setKicked(null)
    if (!mock) {
      setReal(null)
      setStatus('anon')
    }
    navigate(LOGIN_PATH)
  }

  const me = mock ? mockIdentity(role) : (real ?? { ...LOOPBACK, caps: ['ver'] as Capability[] })
  const can = (cap: Capability) => status === 'ready' && me.caps.includes(cap)
  const value: Access = { me, status, can, mock, setRole, signIn, signOut, kicked }

  // sem acesso ainda: só a tela Entrar (nada de tela quebrada ou em branco por trás)
  const onLogin = pathname === LOGIN_PATH
  let body: ReactNode = children
  if (!onLogin && status === 'loading') body = <Gate>conferindo o acesso…</Gate>
  if (!onLogin && status === 'anon') body = <Gate>indo para Entrar…</Gate>
  return <Ctx.Provider value={value}>{body}</Ctx.Provider>
}

function Gate({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center text-[15px] text-muted-foreground">{children}</div>
}

export const useAccess = () => useContext(Ctx)
export const useCan = () => useContext(Ctx).can

export function RoleBadge({ role, caps, className }: { role: Role | null; caps?: number; className?: string }) {
  if (!role)
    return (
      <Badge tone="warn" className={className}>
        avulso{caps ? ` · ${caps} capacidades` : ''}
      </Badge>
    )
  return (
    <Badge tone={ROLE_META[role].tone} className={className}>
      {ROLE_META[role].label}
    </Badge>
  )
}

/** Motivo da trava, visível (não só tooltip): o público não passa o mouse para descobrir. */
export function DenyNote({ cap, className }: { cap: Capability; className?: string }) {
  return <span className={cx('text-[12px] leading-snug text-muted-foreground', className)}>🔒 {denyText(cap)}</span>
}

type GuardProps = ComponentProps<typeof Btn> & {
  cap: Capability
  /** `hide`: some; `disable` (padrão): botão desabilitado + motivo. */
  denied?: 'hide' | 'disable'
  /** Onde o motivo aparece em relação ao botão. */
  note?: 'below' | 'right' | 'none'
}

/** Botão que respeita a capacidade: sem ela, some ou fica desabilitado com o motivo. */
export function GuardBtn({ cap, denied = 'disable', note = 'below', children, className, ...rest }: GuardProps) {
  const can = useCan()
  if (can(cap)) return <Btn className={className} {...rest}>{children}</Btn>
  if (denied === 'hide') return null
  const btn = (
    <Btn {...rest} className={className} disabled onClick={undefined} title={denyText(cap)} aria-description={denyText(cap)}>
      🔒 {children}
    </Btn>
  )
  if (note === 'none') return btn
  return (
    <span className={cx('inline-flex gap-1', note === 'below' ? 'flex-col items-stretch md:items-end' : 'flex-wrap items-center')}>
      {btn}
      <DenyNote cap={cap} />
    </span>
  )
}

/** Link-botão com trava (navegação, ex.: "publicar…"). */
export function GuardLink({ cap, to, children, variant = 'primary', size, className, note = 'below' }: {
  cap: Capability
  to: string
  children: ReactNode
  variant?: ComponentProps<typeof Btn>['variant']
  size?: ComponentProps<typeof Btn>['size']
  className?: string
  note?: 'below' | 'right' | 'none'
}) {
  const can = useCan()
  if (can(cap))
    return (
      <Link to={to} className={className}>
        <Btn variant={variant} size={size} className="w-full">
          {children}
        </Btn>
      </Link>
    )
  return (
    <GuardBtn cap={cap} variant={variant} size={size} className={className} note={note}>
      {children}
    </GuardBtn>
  )
}

/** Tela inteira bloqueada (ex.: Acessos para quem não é admin). */
export function NoAccess({ cap, what }: { cap: Capability; what: string }) {
  const { me } = useAccess()
  return (
    <div className="mx-auto mt-10 max-w-md rounded-lg border border-border bg-card p-6 text-center">
      <div className="text-[32px]">🔒</div>
      <h1 className="mt-2 font-display text-xl font-bold">{what}</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">
        Seu acesso (<RoleBadge role={me.role} caps={me.caps.length} />) não permite {CAP_LABEL[cap]}. Se precisar, peça ao admin.
      </p>
      <Link to="/" className="mt-4 inline-block text-[15px] text-primary">
        ← voltar para o Início
      </Link>
    </div>
  )
}

/** Seletor "ver como…" (só no mock): troca o papel da aba. */
export function RoleSwitcher({ className }: { className?: string }) {
  const { me, setRole, mock } = useAccess()
  if (!mock) return null
  return (
    <div className={cx('rounded-md border border-dashed border-warn/50 p-2', className)}>
      <div className="mb-1.5 text-[12px] font-medium uppercase tracking-wider text-warn">mock · ver como</div>
      <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="papel no mock">
        {ROLES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={me.role === r}
            onClick={() => setRole(r)}
            className={cx(
              'rounded border px-1.5 py-1 text-[13px] transition-colors',
              me.role === r ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {ROLE_META[r].label}
          </button>
        ))}
      </div>
    </div>
  )
}
