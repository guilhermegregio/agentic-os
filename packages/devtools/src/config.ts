/**
 * Config das ferramentas de dev: onde gravar presets/procs/cache, limites e como
 * resolver projetos. O package não conhece o registro de projetos (kb) nem lê env de
 * app nenhum — o app monta a config e a injeta no boot via `configureDevtools`.
 */

/** Um projeto registrado: nome → caminho do repo, mais os subprojetos conhecidos. */
export interface DevProject {
  name: string
  path: string
  subprojects?: Array<{ name: string; subpath: string }>
}

/** Fonte dos projetos registrados (no jarvis, o `kb`). Sem registro, `list()` devolve `[]`. */
export interface ProjectResolver {
  list(): Promise<DevProject[]>
}

/** Subapp de porta fixa que roda fora do gerenciador (aparece como processo externo). */
export interface Prototype {
  app: string
  path: string
  port: number | null
  up: boolean
}

export interface DevtoolsHooks {
  /** Projeto dono dos protótipos e como listá-los; sem isso, nenhum externo. */
  prototypes?: { project: string; list: () => Promise<Prototype[]> }
  /** Host público para checar se uma porta está exposta; `null` sem host. */
  publicHost?: () => string | null
}

export interface DevtoolsConfig {
  resolver: ProjectResolver
  /** Raiz do estado (presets em `commands.json`, registro em `procs.json`). */
  dataDir: string
  /** Cache descartável (JSON do `nx graph`). */
  cacheDir: string
  /** Logs dos processos gerenciados. */
  procsDir: string
  /** Layout do `wtree`: `<dir>/<repo>-<branch>`. */
  worktreesDir: string
  /** Teto de processos gerenciados vivos ao mesmo tempo. */
  maxProcs: number
  /** Nome da variável que ajusta `maxProcs`, citado no erro de limite. */
  maxProcsEnv?: string
  /** Teto do `nx graph` na descoberta de subprojetos. */
  nxTimeoutMs: number
  hooks?: DevtoolsHooks
}

let active: DevtoolsConfig | null = null

/** Injeta a config usada pelos módulos de devtools. Chamar no boot, antes de qualquer uso. */
export function configureDevtools(cfg: DevtoolsConfig): void {
  active = cfg
}

export function devtoolsConfig(): DevtoolsConfig {
  if (!active) throw new Error('devtools sem config: chame configureDevtools(...) no boot')
  return active
}
