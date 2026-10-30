import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { createRuntimeConfig, type RuntimeConfig } from '@agentic-os/agent-runtime'
import { defaultRoots, type Roots } from '@agentic-os/nxt-domain'

/** `server/` (este arquivo vive em `server/boot/`): as features são as pastas irmãs. */
export const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** Raiz do monorepo — base de `NXTAG_ENV_FILE` relativo. */
export const REPO_ROOT = resolve(SERVER_DIR, '../../..')

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost'])

/**
 * Config do app, montada das envs `NXTAG_*` (só aqui; as libs recebem tudo injetado
 * no boot). Estado em disco fora do repo, em `NXTAG_DATA_DIR`
 * (default `~/.local/state/agentic-nxt-agents`).
 */
export interface AppConfig {
  port: number
  /** Interface de escuta; fora do loopback exige `token`. */
  host: string
  token?: string
  runtime: RuntimeConfig
  dataDir: string
  procsDir: string
  /** Main dos repos NXT ("no ar"); um trabalho sobrescreve com os worktrees dele. */
  repos: Roots
  /** Vault do `kb` onde os trabalhos viram planos. */
  kbVault: string
  kbConfig: string
  kbStateDir: string
  codeDir: string
  worktreesDir: string
  operator: string
  maxProcs: number
  nxTimeoutMs: number
  activityStaleHours: number
}

/**
 * Carrega `NXTAG_ENV_FILE` se houver (loader nativo do Node; variáveis do shell têm
 * precedência). Sem a variável, nenhum arquivo é lido — o `.env` da raiz é do jarvis.
 */
export function loadEnvFile(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!env.NXTAG_ENV_FILE) return null
  const file = resolve(REPO_ROOT, env.NXTAG_ENV_FILE)
  if (!existsSync(file)) throw new Error(`NXTAG_ENV_FILE não encontrado: ${file}`)
  process.loadEnvFile(file)
  return file
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const home = homedir()
  const codeDir = env.NXTAG_CODE_DIR ?? join(home, 'code')
  const runtime = createRuntimeConfig({ envPrefix: 'NXTAG', dataDir: join(home, '.local', 'state', 'agentic-nxt-agents'), maxRunning: 2, env })
  const main = defaultRoots(codeDir)
  return {
    port: Number(env.NXTAG_PORT ?? 4748),
    host: env.NXTAG_HOST ?? '127.0.0.1',
    token: env.NXTAG_TOKEN || undefined,
    runtime,
    dataDir: runtime.dataDir,
    procsDir: join(runtime.dataDir, 'procs'),
    repos: {
      app: env.NXTAG_APP_REPO ?? main.app,
      mastra: env.NXTAG_MASTRA_REPO ?? main.mastra,
      agents: env.NXTAG_AGENTS_REPO ?? main.agents,
    },
    kbVault: env.NXTAG_KB_VAULT ?? 'nxt',
    kbConfig: env.NXTAG_KB_CONFIG ?? join(home, '.config', 'kb', 'config.json'),
    kbStateDir: env.NXTAG_KB_STATE_DIR ?? join(home, '.local', 'state', 'kb'),
    codeDir,
    worktreesDir: env.NXTAG_WORKTREES_DIR ?? join(codeDir, 'worktrees'),
    operator: env.NXTAG_OPERATOR ?? userInfo().username,
    maxProcs: Number(env.NXTAG_MAX_PROCS ?? 8),
    nxTimeoutMs: Number(env.NXTAG_NX_TIMEOUT_MS ?? 30_000),
    activityStaleHours: Number(env.NXTAG_ACTIVITY_STALE_HOURS ?? 6),
  }
}

/** Recusa expor a API na rede sem token (a API mexe em worktrees e sessões do Claude). */
export function assertSafeHost(cfg: Pick<AppConfig, 'host' | 'token'>): void {
  if (!LOOPBACK_HOSTS.has(cfg.host) && !cfg.token) throw new Error(`NXTAG_HOST=${cfg.host} expõe a API na rede; defina NXTAG_TOKEN ou volte para 127.0.0.1.`)
}
