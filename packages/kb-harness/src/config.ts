/**
 * Config da camada que lê o harness `kb`: onde estão a config e o estado do `kb`,
 * onde projetos novos nascem, layout dos worktrees e quem assina aprovações. O
 * package não lê env de app nenhum — o app monta a config e a injeta no boot via
 * `configureKbHarness`.
 */

export interface KbHarnessConfig {
  /** `config.json` do `kb`: vaults, projetos e grupos registrados. */
  kbConfig: string
  /** Estado do `kb` (`frozen-contracts.json`). */
  kbStateDir: string
  /** Onde projetos novos nascem: `<dir>/<nome>`. */
  codeDir: string
  /** Layout do `wtree`: `<dir>/<repo>-<branch>`. */
  worktreesDir: string
  /** Horas sem sinal até um plano sem ninguém presente passar de `quiet` para `stale`. */
  activityStaleHours: number
  /** Quem assina aprovações de plano/gate quando o cliente não informa. */
  operator: string
  /** Projeto (nome no `kb`) cujos subapps em `appsDir` são protótipos de porta fixa. */
  prototypes?: { project: string; appsDir: string }
}

let active: KbHarnessConfig | null = null

/** Injeta a config usada pelos módulos do kb-harness. Chamar no boot, antes de qualquer uso. */
export function configureKbHarness(cfg: KbHarnessConfig): void {
  active = cfg
}

export function kbHarnessConfig(): KbHarnessConfig {
  if (!active) throw new Error('kb-harness sem config: chame configureKbHarness(...) no boot')
  return active
}
