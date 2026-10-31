// Portas e pastas dos dois servidores do e2e (o `playwright.config.ts` e os specs usam).
//
// - desktop (flow, cards): `e2e/server.ts` sem controle de acesso + o Vite do web à parte;
// - acesso e mobile: o mesmo server com `NXTAG_E2E_ACCESS=1` — tokens, auditoria, o
//   `web/dist` buildado na MESMA porta (origem única, como no `tailscale serve`) e o
//   Publicar ligado (`NXTAG_DEPLOY=1` só aqui) com receitas falsas.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sandboxPaths } from './sandbox.js'

const scratch = join(homedir(), 'code', '.scratchpad')

export const API_PORT = Number(process.env.NXTAG_E2E_API_PORT ?? 4767)
export const WEB_PORT = Number(process.env.NXTAG_E2E_WEB_PORT ?? 5187)
/** Origem única do servidor com acesso (web + API + previews). */
export const ACCESS_PORT = Number(process.env.NXTAG_E2E_ACCESS_PORT ?? 4768)
export const ACCESS_ORIGIN = `http://127.0.0.1:${ACCESS_PORT}`

/** Sandbox do servidor com acesso (separado do desktop: cada um recria o seu). */
export const ACCESS_DIR = process.env.NXTAG_E2E_ACCESS_DIR ?? join(scratch, 'agentic-nxt-agents-e2e-acesso')
export const accessSandbox = () => sandboxPaths(ACCESS_DIR)

/**
 * Cabeçalhos que o `tailscale serve` põe ao encaminhar de 127.0.0.1: com eles o pedido
 * nunca é loopback de verdade — todo aparelho precisa de token.
 */
export const TAILNET_HEADERS = { 'x-forwarded-for': '100.101.102.7', 'tailscale-user-login': 'e2e@tailnet' }

export const OUTPUT_DIR = process.env.NXTAG_E2E_OUTPUT ?? join(scratch, 'agentic-nxt-agents-e2e-results')
