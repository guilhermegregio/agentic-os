import { configureRuntime } from '@agentic-os/agent-runtime'
import { configureDevtools } from '@agentic-os/devtools'
import { configureKbHarness, kbProjectResolver } from '@agentic-os/kb-harness'
import { configureNxtDomain } from '@agentic-os/nxt-domain'
import type { AppConfig } from './config.js'

/**
 * Cola de boot: injeta a config nas libs. As envs `NXTAG_*` ficam em `config.ts`; as
 * libs nunca as leem.
 */
export function configureLibs(cfg: AppConfig): void {
  configureRuntime(cfg.runtime)
  configureKbHarness({
    kbConfig: cfg.kbConfig,
    kbStateDir: cfg.kbStateDir,
    codeDir: cfg.codeDir,
    worktreesDir: cfg.worktreesDir,
    activityStaleHours: cfg.activityStaleHours,
    operator: cfg.operator,
  })
  configureDevtools({
    resolver: kbProjectResolver(),
    dataDir: cfg.dataDir,
    cacheDir: cfg.runtime.cacheDir,
    procsDir: cfg.procsDir,
    worktreesDir: cfg.worktreesDir,
    maxProcs: cfg.maxProcs,
    maxProcsEnv: 'NXTAG_MAX_PROCS',
    nxTimeoutMs: cfg.nxTimeoutMs,
  })
  configureNxtDomain({ roots: cfg.repos })
}
