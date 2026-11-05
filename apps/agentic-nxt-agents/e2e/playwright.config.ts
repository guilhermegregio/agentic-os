// e2e do agentic-nxt-agents. Dois servidores (`e2e/server.ts`, sandbox dos repos NXT +
// operador falso) e três projetos:
//
// - desktop (1600 px): `flow`, `cards`, `rules` e `work-flow` (o fluxo do trabalho), no
//   Vite do web apontando para o server sem controle de acesso (porta 4767);
// - acesso (1600 px) e mobile (390×844): `access`, `rules-access`, `work-flow-access` e
//   `mobile`, na origem única do server com acesso (porta 4768: o `web/dist` buildado +
//   API + previews), pedidos com os cabeçalhos do `tailscale serve` (nunca loopback) —
//   como o celular pela tailnet.
//
// Chromium do nixpkgs: o target `e2e` do Nx exporta PLAYWRIGHT_BROWSERS_PATH a partir de
// `nix build nixpkgs#playwright-driver.browsers` (nunca caminho fixo de nix store aqui).
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'
import { ACCESS_DIR, ACCESS_ORIGIN, ACCESS_PORT, API_PORT, OUTPUT_DIR, TAILNET_HEADERS, WEB_PORT } from './env.js'

const appDir = fileURLToPath(new URL('..', import.meta.url))
const common = { locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', trace: 'retain-on-failure' as const }
/** `NXTAG_E2E_SKIP_BUILD=1`: reaproveita o `web/dist` que já existe (iterar nos specs). */
const build = process.env.NXTAG_E2E_SKIP_BUILD === '1' ? 'true' : '(cd web && vite build --logLevel warn)'

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  // fora do repo e fora do sandbox (que o server recria a cada subida)
  outputDir: OUTPUT_DIR,
  reporter: [['list']],
  projects: [
    {
      name: 'desktop',
      testMatch: ['flow.spec.ts', 'cards.spec.ts', 'rules.spec.ts', 'work-flow.spec.ts'],
      use: { ...devices['Desktop Chrome'], ...common, baseURL: `http://127.0.0.1:${WEB_PORT}`, viewport: { width: 1600, height: 1000 } },
    },
    {
      name: 'acesso',
      testMatch: ['access.spec.ts', 'rules-access.spec.ts', 'work-flow-access.spec.ts'],
      use: { ...devices['Desktop Chrome'], ...common, baseURL: ACCESS_ORIGIN, viewport: { width: 1600, height: 1000 }, extraHTTPHeaders: TAILNET_HEADERS },
    },
    {
      name: 'mobile',
      testMatch: 'mobile.spec.ts',
      use: {
        ...devices['Pixel 5'],
        ...common,
        baseURL: ACCESS_ORIGIN,
        viewport: { width: 390, height: 844 },
        // 1× como a baseline dos cards (a comparação é pixel a pixel)
        deviceScaleFactor: 1,
        extraHTTPHeaders: TAILNET_HEADERS,
      },
    },
  ],
  webServer: [
    {
      command: 'tsx e2e/server.ts',
      cwd: appDir,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { NXTAG_E2E_API_PORT: String(API_PORT), NXTAG_DEPLOY: '0' },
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
    {
      // origem única: build do web e a API servindo o web/dist na mesma porta
      command: `${build} && tsx e2e/server.ts`,
      cwd: appDir,
      url: `${ACCESS_ORIGIN}/api/health`,
      env: {
        NXTAG_E2E_API_PORT: String(ACCESS_PORT),
        NXTAG_E2E_DIR: ACCESS_DIR,
        NXTAG_E2E_ACCESS: '1',
        NXTAG_E2E_WEB_DIST: 'web/dist',
        // Publicar ligado SÓ neste servidor do e2e (receitas falsas, ver server.ts)
        NXTAG_DEPLOY: '1',
        NXTAG_LOOPBACK_ROLE: 'operador',
      },
      reuseExistingServer: false,
      timeout: 300_000,
      stdout: 'pipe',
    },
  ],
})
