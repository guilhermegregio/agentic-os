import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ensureDirs, runtimeConfig } from './config-core.js'

/** Ajustes do operador, persistidos fora do repo (`<data>/settings.json`). */
export interface Settings {
  /** Quantas sessões podem estar num turno ao mesmo tempo — o freio da máquina. */
  maxRunning: number
  defaultPermissionMode: string
  defaultModel?: string
  /** cwd sugerido ao abrir sessão sem projeto. */
  defaultCwd?: string
}

const file = () => join(runtimeConfig().dataDir, 'settings.json')
/** Defaults nascem da config injetada, no primeiro uso (não no import). */
let current: Settings | null = null
let loaded = false

function settings(): Settings {
  return (current ??= { maxRunning: runtimeConfig().maxRunning, defaultPermissionMode: 'default' })
}

export async function loadSettings(): Promise<Settings> {
  if (loaded) return settings()
  loaded = true
  ensureDirs()
  try {
    current = { ...settings(), ...JSON.parse(await readFile(file(), 'utf8')) }
  } catch {
    // primeira execução: defaults
  }
  return settings()
}

export function getSettings(): Settings {
  return settings()
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...settings(), ...patch }
  if (!Number.isFinite(next.maxRunning) || next.maxRunning < 1) next.maxRunning = 1
  if (next.maxRunning > 16) next.maxRunning = 16
  current = next
  ensureDirs()
  await writeFile(file(), JSON.stringify(current, null, 2), 'utf8')
  return current
}
