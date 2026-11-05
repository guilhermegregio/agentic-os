/**
 * Núcleo genérico de execução de agents (Claude Agent SDK): sessões, persistência,
 * preço, custos, probe da conta e settings. O app injeta a config no boot com
 * `configureRuntime(createRuntimeConfig({ envPrefix: '...' }))`.
 */
export * from './config-core.js'
export * from './agent.js'
export * from './delegation.js'
export * from './pricing.js'
export * from './probe.js'
export * from './settings.js'
/** Persistência em disco das sessões (`<data>/sessions`). */
export * as store from './store.js'
/** Custos lidos dos transcripts do CLI (`~/.claude/projects`). */
export * as usage from './usage.js'
