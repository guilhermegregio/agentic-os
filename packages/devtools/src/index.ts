/**
 * Ferramentas de dev genéricas: frota do herdr, worktrees no layout do `wtree`,
 * descoberta de subprojetos, catálogo de comandos e processos gerenciados. O app
 * injeta a config no boot com `configureDevtools({ resolver, ... })`.
 */
export * from './config.js'
export * from './net.js'
/** Frota de agentes e panes do herdr. */
export * as herdr from './herdr.js'
/** Worktrees git no layout do `wtree`. */
export * as worktrees from './worktrees.js'
/** Subprojetos ao vivo de um repo (nx, pnpm-workspace, pastas). */
export * as workspace from './workspace.js'
/** Catálogo de comandos por alvo e presets salvos. */
export * as commands from './commands.js'
/** Processos gerenciados (logs + re-attach após restart). */
export * as procs from './procs.js'
