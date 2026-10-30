import type { Roots } from './registry.js'

/**
 * Config do domínio NXT: onde estão os 3 repos na versão "no ar" (a main de cada um)
 * e o teto da extração por subprocesso. O package não lê env de app nenhum — o app
 * monta a config e a injeta no boot via `configureNxtDomain`.
 */
export interface NxtDomainConfig {
  /** Raízes da main dos repos NXT; um trabalho sobrescreve com os worktrees dele. */
  roots: Roots
  /** Teto de cada extração `tsx` com cwd num repo (default 60s). */
  extractTimeoutMs?: number
}

let active: NxtDomainConfig | null = null

/** Injeta a config usada pelos módulos do nxt-domain. Chamar no boot, antes de qualquer uso. */
export function configureNxtDomain(cfg: NxtDomainConfig): void {
  active = cfg
}

export function nxtDomainConfig(): NxtDomainConfig {
  if (!active) throw new Error('nxt-domain sem config: chame configureNxtDomain({ roots }) no boot')
  return active
}

/** Teto da extração; funciona sem config (testes chamam as funções com raízes explícitas). */
export const extractTimeoutMs = () => active?.extractTimeoutMs ?? 60_000
