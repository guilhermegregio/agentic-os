import type { ProjectResolver } from '@agentic-os/devtools'
import { kbConfig } from './harness.js'

/** Registro de projetos do `kb` (nome → repo) como `ProjectResolver` do devtools. */
export function kbProjectResolver(): ProjectResolver {
  return { list: async () => (await kbConfig()).projects }
}
