import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { configureRuntime, createRuntimeConfig, runtimeConfig } from './config-core.js'

test('createRuntimeConfig: lê as variáveis com o prefixo do app', () => {
  const cfg = createRuntimeConfig({
    envPrefix: 'FOO',
    dataDir: '/nao/usado',
    env: { FOO_DATA_DIR: '/data', FOO_MAX_RUNNING: '5', FOO_CLAUDE_BIN: '/bin/claude', CLAUDE_CONFIG_DIR: '/cc' },
  })
  assert.deepEqual(cfg, {
    dataDir: '/data',
    sessionsDir: '/data/sessions',
    cacheDir: '/data/cache',
    claudeHome: '/cc',
    claudeProjectsDir: '/cc/projects',
    claudeBin: '/bin/claude',
    maxRunning: 5,
  })
})

test('createRuntimeConfig: ignora variáveis de outro prefixo e cai nos defaults', () => {
  const cfg = createRuntimeConfig({ envPrefix: 'FOO', dataDir: '/d', env: { BAR_DATA_DIR: '/x', BAR_MAX_RUNNING: '9' } })
  assert.equal(cfg.dataDir, '/d')
  assert.equal(cfg.maxRunning, 2)
  assert.equal(cfg.claudeBin, undefined)
  assert.equal(cfg.claudeHome, join(homedir(), '.claude'))
})

test('createRuntimeConfig: sem dataDir, usa ~/.local/state/<prefixo minúsculo>', () => {
  const cfg = createRuntimeConfig({ envPrefix: 'FOO', maxRunning: 3, env: {} })
  assert.equal(cfg.dataDir, join(homedir(), '.local', 'state', 'foo'))
  assert.equal(cfg.maxRunning, 3)
})

test('runtimeConfig: devolve a config injetada', () => {
  const cfg = createRuntimeConfig({ envPrefix: 'FOO', dataDir: '/d', env: {} })
  configureRuntime(cfg)
  assert.equal(runtimeConfig(), cfg)
})
