import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRuntimeConfig, type RuntimeConfig } from '@agentic-os/agent-runtime'
import { defaultRoots, type Roots } from '@agentic-os/nxt-domain'
import { parseLoopbackRole, type Role } from '../access/caps.js'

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
  /** Interface de escuta; `tailscale` vira o IP do Tailscale no boot (`resolveHost`). Fora do loopback exige token. */
  host: string
  /** `NXTAG_TOKEN` (legado): vale como admin, identificado como `env`. */
  token?: string
  /** `NXTAG_LOOPBACK_ROLE` (default `operador`; `none` → `null`): papel do loopback de verdade sem token. */
  loopbackRole: Role | null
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
  /** `NXTAG_PERMISSION_MODE` (default `auto`): como o operador decide as permissões. */
  permissionMode: OperatorPermissionMode
  maxProcs: number
  nxTimeoutMs: number
  activityStaleHours: number
  /** `NXTAG_WEB_DIST` (default `web/dist`): o web buildado que a API serve na mesma porta. */
  webDist: string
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
    loopbackRole: parseLoopbackRole(env.NXTAG_LOOPBACK_ROLE),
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
    permissionMode: permissionModeFrom(env.NXTAG_PERMISSION_MODE),
    maxProcs: Number(env.NXTAG_MAX_PROCS ?? 8),
    nxTimeoutMs: Number(env.NXTAG_NX_TIMEOUT_MS ?? 30_000),
    activityStaleHours: Number(env.NXTAG_ACTIVITY_STALE_HOURS ?? 6),
    webDist: env.NXTAG_WEB_DIST ? resolve(REPO_ROOT, env.NXTAG_WEB_DIST) : resolve(SERVER_DIR, '../web/dist'),
  }
}

/**
 * `NXTAG_HOST=tailscale` → o IPv4 do Tailscale da máquina (`tailscale ip -4`). Sem o
 * Tailscale ativo, falha com mensagem clara. Qualquer outro valor passa direto.
 */
export function resolveHost(host: string, run: () => string = () => execFileSync('tailscale', ['ip', '-4'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] })): string {
  if (host !== 'tailscale') return host
  let out: string
  try {
    out = run()
  } catch (e) {
    const why = e instanceof Error ? e.message.split('\n')[0] : String(e)
    throw new Error(`NXTAG_HOST=tailscale, mas \`tailscale ip -4\` falhou (${why}). Ligue o Tailscale (\`tailscale up\`) ou use NXTAG_HOST=127.0.0.1.`)
  }
  const ip = out
    .split(/\s+/)
    .map((x) => x.trim())
    .find((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x))
  if (!ip) throw new Error('NXTAG_HOST=tailscale, mas o Tailscale não tem IPv4 nesta máquina. Ligue o Tailscale (`tailscale up`) ou use NXTAG_HOST=127.0.0.1.')
  return ip
}

/**
 * Recusa expor a API na rede sem nenhum acesso: fora do loopback precisa de pelo menos
 * um token cadastrado (que valha) ou de `NXTAG_TOKEN` (a API mexe em worktrees e sessões do Claude).
 */
export function assertSafeHost(cfg: Pick<AppConfig, 'host' | 'token'> & { tokens?: number }): void {
  if (LOOPBACK_HOSTS.has(cfg.host) || cfg.token || (cfg.tokens ?? 0) > 0) return
  throw new Error(
    `NXTAG_HOST=${cfg.host} expõe a API na rede e não há nenhum token cadastrado: crie um token antes ` +
      `(pnpm nx run agentic-nxt-agents:access -- create --role admin --name "…"), defina NXTAG_TOKEN ou volte para 127.0.0.1.`,
  )
}

/** Modos aceitos para o operador. O guard de deploy vale em todos (hook `PreToolUse`). */
export const OPERATOR_PERMISSION_MODES = ['auto', 'acceptEdits', 'default', 'bypassPermissions'] as const
export type OperatorPermissionMode = (typeof OPERATOR_PERMISSION_MODES)[number]

/** `auto` (classificador decide, sem pedir a você) salvo outro modo válido na env. */
export function permissionModeFrom(v: string | undefined): OperatorPermissionMode {
  return (OPERATOR_PERMISSION_MODES as readonly string[]).includes(v ?? '') ? (v as OperatorPermissionMode) : 'auto'
}
