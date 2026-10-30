/**
 * Leitura do harness `kb`: config, planos e tasks do devflow, gates e contratos,
 * atividade dos planos, detalhe de projetos e criação de projeto novo. Os parsers
 * seguem o CLI `kb` — mudam junto com ele. O app injeta a config no boot com
 * `configureKbHarness({...})` e passa `kbProjectResolver()` ao devtools.
 */
export * from './config.js'
export * from './resolver.js'
/** Config do kb, planos, frontmatter e contratos. */
export * as harness from './harness.js'
/** Ações sobre planos: status, gates e `kb dev`. */
export * as planops from './planops.js'
/** Estado de atividade dos planos (herdr, sessões, transcripts, git). */
export * as activity from './activity.js'
/** Detalhe, docs e contratos de um projeto. */
export * as projectinfo from './projectinfo.js'
/** Bootstrap de projeto novo (`kb project add`). */
export * as projects from './projects.js'
