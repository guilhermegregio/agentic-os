// Travas do Publicar. `deploy` é só do papel admin; o servidor ainda pode estar com o
// Publicar desligado (`NXTAG_DEPLOY`). `enforced: false` só no servidor do e2e (montado sem
// acesso): lá a API não confere capacidade, então a tela também não trava.
import type { ComponentProps } from 'react'
import { Link } from 'react-router'
import { GuardBtn } from '~/components/access'
import { Btn } from '~/components/ui'
import { useApi } from '~/lib/use-api'
import { getDeployStatus } from './api'
import { DISABLED, type DeployStatus } from './publish'

/** Status do Publicar no servidor (`null` enquanto carrega; erro = desligado e conferindo). */
export function useDeployStatus(): DeployStatus | null {
  const { data, error } = useApi(getDeployStatus)
  return data ?? (error ? { enabled: false, enforced: true, busy: null } : null)
}

type GuardProps = ComponentProps<typeof GuardBtn>

/** Botão que exige `deploy` (publicar, desfazer, "marcar como no ar"). */
export function DeployBtn({ enforced = true, ...props }: Omit<GuardProps, 'cap'> & { enforced?: boolean }) {
  if (!enforced) {
    const { denied: _d, note: _n, ...rest } = props
    return <Btn {...rest} />
  }
  return <GuardBtn cap="deploy" {...props} />
}

/** Motivo visível ao lado do botão travado. */
export function Why({ children }: { children: string }) {
  return <span className="text-[12px] leading-snug text-muted-foreground">🔒 {children}</span>
}

/** "publicar…": abre o Publicar para quem tem `ver`; desligado → desabilitado com o motivo. */
export function PublishLink({ id, enabled, size = 'sm', className }: { id: string; enabled: boolean; size?: ComponentProps<typeof Btn>['size']; className?: string }) {
  if (!enabled)
    return (
      <span className={`inline-flex flex-col items-stretch gap-1 md:items-end ${className ?? ''}`}>
        <Btn size={size} variant="primary" disabled title={DISABLED} aria-description={DISABLED}>
          🔒 publicar…
        </Btn>
        <Why>{DISABLED}</Why>
      </span>
    )
  return (
    <Link to={`/works/${id}/publicar`} className={className}>
      <Btn size={size} variant="primary" className="w-full">
        🚀 publicar…
      </Btn>
    </Link>
  )
}
