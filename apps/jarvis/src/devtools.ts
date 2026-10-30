import { configureDevtools } from '@agentic-os/devtools'
import { DATA_DIR, CACHE_DIR, MAX_PROCS, NX_GRAPH_TIMEOUT_MS, PROCS_DIR, PROTOTYPES_PROJECT, WORKTREES_DIR, publicHost } from './config.js'
import { kbConfig } from './harness.js'
import { prototypes } from './planops.js'

/**
 * Config de `@agentic-os/devtools` no boot: o registro de projetos é o `kb` (nome →
 * repo) e os protótipos de porta fixa chegam por hook. As envs `JARVIS_*` ficam em
 * `config.ts`; o package nunca as lê.
 */
configureDevtools({
  resolver: { list: async () => (await kbConfig()).projects },
  dataDir: DATA_DIR,
  cacheDir: CACHE_DIR,
  procsDir: PROCS_DIR,
  worktreesDir: WORKTREES_DIR,
  maxProcs: MAX_PROCS,
  maxProcsEnv: 'JARVIS_MAX_PROCS',
  nxTimeoutMs: NX_GRAPH_TIMEOUT_MS,
  hooks: {
    publicHost,
    ...(PROTOTYPES_PROJECT ? { prototypes: { project: PROTOTYPES_PROJECT, list: prototypes } } : {}),
  },
})
