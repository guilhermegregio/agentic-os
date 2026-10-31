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

export type CreatedToken = { token: AccessToken; secret: string; url: string }

export type AuditEntry = {
  id: string
  at: string
  who: string
  role: Role | null
  /** O que aconteceu, em linguagem simples. */
  what: string
  kind: 'entrar' | 'gerar' | 'trabalho' | 'publicar' | 'acessos' | 'negado'
  from: { device: string; ip: string }
  target?: string
}

export type LoginResult = { ok: true; role: Role; name: string } | { ok: false; reason: 'invalido' | 'revogado' | 'expirado'; detail: string }
