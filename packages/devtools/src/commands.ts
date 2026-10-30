import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { devtoolsConfig } from './config.js'
import { discover, portOf } from './workspace.js'

/**
 * Catálogo de comandos por alvo (raiz e cada subprojeto): scripts do package.json,
 * targets do nx e presets salvos. Presets vivem em `<dataDir>/commands.json` — o repo
 * nunca é escrito.
 */

export type CommandMode = 'serve' | 'run'

export interface Command {
  id: string
  label: string
  cmd: string
  source: 'script' | 'nx' | 'preset'
  mode: CommandMode
  port?: number
}

export interface Target {
  id: string
  label: string
  cwd: string
  commands: Command[]
}

export interface Preset {
  id: string
  project: string
  cwd: string
  label: string
  cmd: string
  mode: CommandMode
  target: string
}

const presetsFile = () => join(devtoolsConfig().dataDir, 'commands.json')
const SERVE = /^(dev|start|serve|preview|watch|storybook)(:|$)/

export const modeOf = (label: string, cmd: string): CommandMode => (SERVE.test(label) || /--watch/.test(cmd) ? 'serve' : 'run')

async function scriptsOf(dir: string): Promise<Record<string, string>> {
  try {
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
    return pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
  } catch {
    return {}
  }
}

export async function presets(): Promise<Preset[]> {
  try {
    const raw = JSON.parse(await readFile(presetsFile(), 'utf8'))
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

/** Ler-alterar-gravar em fila: dois POSTs ao mesmo tempo não se atropelam. */
let queue: Promise<unknown> = Promise.resolve()
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

async function savePresets(list: Preset[]) {
  const file = presetsFile()
  await mkdir(devtoolsConfig().dataDir, { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(list, null, 2), 'utf8')
  await rename(tmp, file)
}

const command = (id: string, label: string, cmd: string, source: Command['source'], port?: number, mode = modeOf(label, cmd)): Command => {
  const pt = portOf(cmd) ?? port
  return { id, label, cmd, source, mode, ...(pt ? { port: pt } : {}) }
}
const fromPreset = (p: Preset) => command(p.id, p.label, p.cmd, 'preset', undefined, p.mode)

/** `null` quando o projeto não está registrado. */
export async function catalog(name: string): Promise<{ targets: Target[]; warning?: string } | null> {
  const proj = (await devtoolsConfig().resolver.list()).find((p) => p.name === name)
  if (!proj) return null
  const saved = (await presets()).filter((p) => p.project === name)
  const presetsFor = (target: string) => saved.filter((p) => p.target === target).map(fromPreset)

  const warnings: string[] = []
  const rootScripts = await scriptsOf(proj.path)
  const targets: Target[] = [
    {
      id: 'root',
      label: 'raiz',
      cwd: proj.path,
      commands: [...Object.entries(rootScripts).map(([s, body]) => command(`script:${s}`, s, `pnpm run ${s}`, 'script', portOf(body))), ...presetsFor('root')],
    },
  ]

  try {
    const ws = await discover(proj.path)
    if (ws.warning) warnings.push(ws.warning)
    for (const s of ws.subprojects.filter((x) => !x.missing)) {
      const scripts = await scriptsOf(s.path)
      targets.push({
        id: s.root,
        label: s.name,
        cwd: proj.path,
        commands: [
          ...s.scripts.map((x) => command(`script:${s.root}:${x}`, x, `pnpm -C ${s.root} run ${x}`, 'script', portOf(scripts[x]) ?? (x === 'dev' ? s.port : undefined))),
          ...(ws.tool === 'nx' ? s.targets.map((t) => command(`nx:${s.name}:${t}`, t, `pnpm exec nx run ${s.name}:${t}`, 'nx', portOf(scripts[t]) ?? (t === 'dev' ? s.port : undefined))) : []),
          ...presetsFor(s.root),
        ],
      })
    }
  } catch (e) {
    warnings.push(`descoberta de subprojetos falhou: ${e instanceof Error ? e.message : e}`)
  }

  // Preset de um alvo que sumiu do disco não some da tela: cai na raiz.
  const known = new Set(targets.map((t) => t.id))
  targets[0].commands.push(...saved.filter((p) => !known.has(p.target)).map(fromPreset))

  return { targets, ...(warnings.length ? { warning: warnings.join(' · ') } : {}) }
}

export interface PresetInput {
  cwd?: string
  label?: string
  cmd?: string
  mode?: string
  target?: string
}

export class PresetError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404,
  ) {
    super(message)
  }
}

export async function addPreset(name: string, input: PresetInput): Promise<Preset> {
  const proj = (await devtoolsConfig().resolver.list()).find((p) => p.name === name)
  if (!proj) throw new PresetError(`projeto não encontrado: ${name}`, 404)
  const label = String(input.label ?? '').trim()
  const cmd = String(input.cmd ?? '').trim()
  if (!label || !cmd) throw new PresetError('nome e comando são obrigatórios', 400)
  const preset: Preset = {
    id: `pre-${randomUUID().slice(0, 8)}`,
    project: name,
    cwd: input.cwd || proj.path,
    label,
    cmd,
    mode: input.mode === 'serve' ? 'serve' : 'run',
    target: input.target || 'root',
  }
  await serial(async () => savePresets([...(await presets()), preset]))
  return preset
}

/** `false` quando o preset não existe (nesse projeto). */
export function removePreset(name: string, id: string): Promise<boolean> {
  return serial(async () => {
    const list = await presets()
    const next = list.filter((p) => !(p.id === id && p.project === name))
    if (next.length === list.length) return false
    await savePresets(next)
    return true
  })
}
