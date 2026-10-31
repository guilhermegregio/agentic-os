import type { Principal } from '~/components/access'
import type { Capability, Role } from '~/lib/access'

/** Token de acesso (o segredo nunca volta da API depois de criado). */
export type AccessToken = {
  id: string
  name: string
  /** `null` = capacidades avulsas. */
  role: Role | null
  caps: Capability[]
  createdAt: string
  createdBy: string
  expiresAt?: string
  revokedAt?: string
  revokedBy?: string
  lastUsedAt?: string
  /** De onde: máquina na tailnet + IP do Tailscale. */
  lastFrom?: { device: string; ip: string; kind: 'celular' | 'computador' | 'tablet' }
  /** Prefixo visível do segredo (para reconhecer sem expor). */
  prefix: string
}

export type NewToken = { name: string; role: Role | null; caps: Capability[]; expiresInDays: number | null }

/** Criado: o segredo volta só aqui; `url` é o link do QR (código de uso único no `#`, nunca o token). */
export type CreatedToken = { token: AccessToken; secret: string; url: string; qrExpiresAt: string }

export type AuditEntry = {
  id: string
  at: string
  who: string
  role: Role | null
  /** O que aconteceu, em linguagem simples. */
  what: string
  kind: 'entrar' | 'gerar' | 'trabalho' | 'publicar' | 'acessos' | 'negado' | 'outro'
  from: { device: string; ip: string }
  target?: string
  /** Faz parte de uma publicação (inclusive tentativa negada): entra no filtro "publicações". */
  publish?: boolean
}

export type LoginFail = 'invalido' | 'revogado' | 'expirado' | 'qr'

export type LoginResult = { ok: true; token: string; principal: Principal } | { ok: false; reason: LoginFail; detail: string }
