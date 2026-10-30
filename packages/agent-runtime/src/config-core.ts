import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

/**
 * Config do runtime de agents: onde gravar sessões/cache/settings, quantas sessões
 * rodam juntas e qual binário do Claude usar. O package não lê env de app nenhum
 * por conta própria — o app monta a config com o prefixo dele e a injeta no boot
 * via `configureRuntime`.
 */
export interface RuntimeConfig {
  /** Raiz do estado em disco (XDG state, fora do repo). */
  dataDir: string
  sessionsDir: string
  cacheDir: string
  /** Onde o CLI do Claude Code guarda os transcripts (fonte do painel de custos). */
  claudeHome: string
  claudeProjectsDir: string
  /** Binário do Claude Code CLI; sem isso, `which claude` e depois o embutido no SDK. */
  claudeBin?: string
  /** Limite inicial de sessões num turno ao mesmo tempo (ajustável ao vivo em settings). */
  maxRunning: number
}

export interface RuntimeConfigInput {
  /** Prefixo das variáveis do app: `FOO` → `FOO_DATA_DIR`, `FOO_MAX_RUNNING`, `FOO_CLAUDE_BIN`. */
  envPrefix: string
  /** Default de `dataDir` sem `<PREFIX>_DATA_DIR`; sem ele, `~/.local/state/<prefixo minúsculo>`. */
  dataDir?: string
  /** Default de `maxRunning` sem `<PREFIX>_MAX_RUNNING`. */
  maxRunning?: number
  /** Fonte das variáveis (default `process.env`). */
  env?: NodeJS.ProcessEnv
}

export function createRuntimeConfig({ envPrefix, dataDir, maxRunning = 2, env = process.env }: RuntimeConfigInput): RuntimeConfig {
  const dir = env[`${envPrefix}_DATA_DIR`] ?? dataDir ?? join(homedir(), '.local', 'state', envPrefix.toLowerCase())
  const claudeHome = env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
  return {
    dataDir: dir,
    sessionsDir: join(dir, 'sessions'),
    cacheDir: join(dir, 'cache'),
    claudeHome,
    claudeProjectsDir: join(claudeHome, 'projects'),
    claudeBin: env[`${envPrefix}_CLAUDE_BIN`],
    maxRunning: Number(env[`${envPrefix}_MAX_RUNNING`] ?? maxRunning),
  }
}

let active: RuntimeConfig | null = null

/** Injeta a config usada pelos módulos do runtime. Chamar no boot, antes de qualquer uso. */
export function configureRuntime(cfg: RuntimeConfig): void {
  active = cfg
}

export function runtimeConfig(): RuntimeConfig {
  if (!active) throw new Error('agent-runtime sem config: chame configureRuntime(createRuntimeConfig(...)) no boot')
  return active
}

export function ensureDirs(cfg: RuntimeConfig = runtimeConfig()) {
  for (const d of [cfg.dataDir, cfg.sessionsDir, cfg.cacheDir]) mkdirSync(d, { recursive: true })
}
