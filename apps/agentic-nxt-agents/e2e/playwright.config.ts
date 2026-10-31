// e2e do agentic-nxt-agents: sobe o server do e2e (`e2e/server.ts`, sandbox dos repos
// NXT + operador falso) e o Vite do web apontando para ele. Chromium do nixpkgs: o
// target `e2e` do Nx exporta PLAYWRIGHT_BROWSERS_PATH a partir de
// `nix build nixpkgs#playwright-driver.browsers` (nunca caminho fixo de nix store aqui).
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

const API_PORT = Number(process.env.NXTAG_E2E_API_PORT ?? 4767)
const WEB_PORT = Number(process.env.NXTAG_E2E_WEB_PORT ?? 5187)
const appDir = fileURLToPath(new URL('..', import.meta.url))

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  // fora do repo e fora do sandbox (que o server recria a cada subida)
  outputDir: process.env.NXTAG_E2E_OUTPUT ?? join(homedir(), 'code', '.scratchpad', 'agentic-nxt-agents-e2e-results'),
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    ...devices['Desktop Chrome'],
    viewport: { width: 1600, height: 1000 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'tsx e2e/server.ts',
      cwd: appDir,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { NXTAG_E2E_API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      command: 'vite --strictPort',
      cwd: `${appDir}web`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { NXTAG_WEB_PORT: String(WEB_PORT), NXTAG_API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
