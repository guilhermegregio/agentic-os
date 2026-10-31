import type { Hono } from 'hono'
import type { SessionManager } from '@agentic-os/agent-runtime'
import type { procs } from '@agentic-os/devtools'
import type { activity, harness, planops, projectinfo } from '@agentic-os/kb-harness'
import type { Roots } from '@agentic-os/nxt-domain'
import type { AppAccess } from '../access/access.js'
import type { AppConfig } from './config.js'

/** O que cada feature recebe no `register`: config, raízes "no ar", sessões, processos e o kb. */
export interface AppContext {
  cfg: AppConfig
  /** Main dos repos NXT; `resolveRoots(overrides)` do nxt-domain troca por worktrees. */
  roots: Roots
  sessions: SessionManager
  procs: typeof procs
  kb: {
    /** Vault onde os trabalhos viram planos (`NXTAG_KB_VAULT`). */
    vault: string
    harness: typeof harness
    planops: typeof planops
    activity: typeof activity
    projectinfo: typeof projectinfo
  }
  dataDir: string
  /**
   * Acesso (tokens, auditoria, `need`). O `createApp` sempre preenche antes das
   * features; opcional só para testes de unidade que montam uma feature sozinha.
   */
  access?: AppAccess
}

/**
 * Contrato de uma feature: `server/<feature>/routes.ts` exporta `register`. O boot
 * descobre as pastas sozinho — feature nova não edita o boot.
 */
export type RegisterFeature = (app: Hono, ctx: AppContext) => void | Promise<void>
