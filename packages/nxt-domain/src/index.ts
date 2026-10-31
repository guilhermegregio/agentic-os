/**
 * Conhecimento estruturado dos 3 repos da NXT — app (nxt-app-workout), Mastra
 * (nxtapp-vps) e skills (nxt-training-agents): registry de raízes (main ou worktree),
 * catálogo, perguntas da anamnese × lugares, fluxos do Mastra e checagens de drift.
 * Só lê os repos; o que precisa de código rodando vai por `tsx` em subprocesso com cwd
 * no repo. O app injeta a config no boot com `configureNxtDomain({ roots })`.
 */
export * from './config.js'
export * from './registry.js'
export * from './types.js'
export { PRODUCT_IDS, PRODUCTS, SECTIONS, type ProductSpec } from './products.js'
export { snapshot, type Snapshot } from './extract.js'
export { compareQuestions, questions, questionsHealth } from './questions.js'
export { flow, routingDrift, simulate, type Simulation } from './flows.js'
export { catalog, type Catalog, type MatrixRow } from './catalog.js'
export { DRIFT_CHECK_IDS, runDriftChecks } from './drift/index.js'
export * from './attachments/index.js'
export * from './rules/index.js'
