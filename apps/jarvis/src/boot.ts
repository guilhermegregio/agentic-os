import { configureDevtools } from '@agentic-os/devtools'
import { configureKbHarness, kbProjectResolver, planops } from '@agentic-os/kb-harness'
import {
  ACTIVITY_STALE_HOURS,
  CACHE_DIR,
  CODE_DIR,
  DATA_DIR,
  KB_CONFIG,
  KB_STATE_DIR,
  MAX_PROCS,
  NX_GRAPH_TIMEOUT_MS,
  OPERATOR,
  PROCS_DIR,
  PROTOTYPES_APPS_DIR,
  PROTOTYPES_PROJECT,
  WORKTREES_DIR,
  publicHost,
} from './config.js'

/**
 * Cola de boot: injeta a config dos packages. O registro de projetos é o `kb`
 * (`kbProjectResolver`) e os protótipos de porta fixa chegam ao devtools por hook.
 * As envs `JARVIS_*` ficam em `config.ts`; os packages nunca as leem.
 */
configureKbHarness({
  kbConfig: KB_CONFIG,
  kbStateDir: KB_STATE_DIR,
  codeDir: CODE_DIR,
  worktreesDir: WORKTREES_DIR,
  activityStaleHours: ACTIVITY_STALE_HOURS,
  operator: OPERATOR,
  ...(PROTOTYPES_PROJECT ? { prototypes: { project: PROTOTYPES_PROJECT, appsDir: PROTOTYPES_APPS_DIR } } : {}),
})

configureDevtools({
  resolver: kbProjectResolver(),
  dataDir: DATA_DIR,
  cacheDir: CACHE_DIR,
  procsDir: PROCS_DIR,
  worktreesDir: WORKTREES_DIR,
  maxProcs: MAX_PROCS,
  maxProcsEnv: 'JARVIS_MAX_PROCS',
  nxTimeoutMs: NX_GRAPH_TIMEOUT_MS,
  hooks: {
    publicHost,
    ...(PROTOTYPES_PROJECT ? { prototypes: { project: PROTOTYPES_PROJECT, list: planops.prototypes } } : {}),
  },
})
