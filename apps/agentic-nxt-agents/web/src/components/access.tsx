// Sessão de acesso + travas de UI. No mock o papel vem do seletor (`nxtag:role` na aba,
// `?role=` na URL); fora do mock tudo liberado (o real ainda não tem token).
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CAP_LABEL, denyText, isRole, ROLE_CAPS, ROLE_META, ROLES, type Capability, type Role } from '~/lib/access'
import { cx } from '~/lib/format'
import { isMock } from '~/lib/http'
import { Badge, Btn } from './ui'

const ROLE_KEY = 'nxtag:role'

export type Identity = { name: string; device: string; role: Role; caps: Capability[] }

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

type Access = { me: Identity; can: (cap: Capability) => boolean; setRole: (r: Role) => void; mock: boolean }

const identity = (role: Role): Identity => ({ ...MOCK_PEOPLE[role], role, caps: ROLE_CAPS[role] })

const Ctx = createContext<Access>({ me: identity('admin'), can: () => true, setRole: () => {}, mock: false })

export function AccessProvider({ children }: { children: ReactNode }) {
  const mock = isMock()
  const [role, setRoleState] = useState<Role>(initialRole)
  const me = identity(role)
  const setRole = (r: Role) => {
    sessionStorage.setItem(ROLE_KEY, r)
    setRoleState(r)
  }
  // fora do mock ainda não há token: vale o loopback sem token = operador (D3), sem deploy nem acessos
  const can = (cap: Capability) => (mock ? me.caps : ROLE_CAPS.operador).includes(cap)
  return <Ctx.Provider value={{ me, can, setRole, mock }}>{children}</Ctx.Provider>
}

export const useAccess = () => useContext(Ctx)
export const useCan = () => useContext(Ctx).can

export function RoleBadge({ role, className }: { role: Role; className?: string }) {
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
        Seu acesso (<RoleBadge role={me.role} />) não permite {CAP_LABEL[cap]}. Se precisar, peça ao admin.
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
