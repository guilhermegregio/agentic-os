import { serve } from '@hono/node-server'
import { loadSettings, SessionManager } from '@agentic-os/agent-runtime'
import { procs } from '@agentic-os/devtools'
import { activity, harness, planops, projectinfo } from '@agentic-os/kb-harness'
import { createApp } from './app.js'
import { configureLibs } from './boot.js'
import { assertSafeHost, loadConfig, loadEnvFile, SERVER_DIR } from './config.js'
import type { AppContext } from './context.js'

async function main() {
  const envFile = loadEnvFile()
  const cfg = loadConfig()
  try {
    assertSafeHost(cfg)
  } catch (e) {
    console.error(`agentic-nxt-agents: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
  configureLibs(cfg)
  await loadSettings()
  const sessions = new SessionManager()
  await sessions.boot()
  try {
    procs.init()
  } catch (e) {
    console.error('procs: boot falhou', e)
  }
  activity.useSessions(() => sessions.list())

  const ctx: AppContext = {
    cfg,
    roots: cfg.repos,
    sessions,
    procs,
    kb: { vault: cfg.kbVault, harness, planops, activity, projectinfo },
    dataDir: cfg.dataDir,
  }
  const { app, features } = await createApp(ctx, { featuresDir: SERVER_DIR, token: cfg.token })

  serve({ fetch: app.fetch, port: cfg.port, hostname: cfg.host }, (info) => {
    const url = `http://${info.address.includes(':') ? `[${info.address}]` : info.address}:${info.port}`
    console.log(
      `agentic-nxt-agents em ${url}  (env: ${envFile ?? 'nenhum arquivo'}; token: ${cfg.token ? 'sim' : 'não'}; features: ${features.join(', ') || 'nenhuma'}; dados: ${cfg.dataDir})`,
    )
  })
  const bye = () => {
    sessions.closeAll()
    setTimeout(() => process.exit(0), 300)
  }
  process.on('SIGINT', bye)
  process.on('SIGTERM', bye)
}
void main()
