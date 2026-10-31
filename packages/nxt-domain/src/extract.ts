// Extração que precisa do código rodando: opções da anamnese, catálogos de preferências
// e schemas zod. Vai por subprocesso `tsx` com cwd na raiz do repo (main ou worktree),
// importando só módulos puros — ver `extract-worker.ts`. O resto do domínio é parse
// estático (`source.ts`).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { extractTimeoutMs } from './config.js'
import { APP, MASTRA, PRODUCTS } from './products.js'
import { blockAt, read, splitTop } from './source.js'

/** Item do catálogo de preferências do `plan-core` (`PreferenceItem`). */
export type PrefItem = {
  id: string
  answersKey: string
  section: string
  label: string
  kind: string
  options?: { id: string; label: string; description?: string }[]
  conditional?: { field: string; excludeValues: string[] }
}

/** Descrição serializável de um schema zod. */
export type ZodDesc = {
  type: 'object' | 'enum' | 'string' | 'boolean' | 'number' | 'literal' | 'array' | 'union' | 'any' | 'unknown'
  shape?: Record<string, ZodDesc>
  values?: string[]
  value?: string | number | boolean
  element?: ZodDesc
  options?: ZodDesc[]
  int?: boolean
  min?: number
  max?: number
  optional?: boolean
  hasDefault?: boolean
  name?: string
}

/** Argumento passado ao builder do catálogo: um export do anamnese-core ou `numericOptions(export, sufixo)`. */
export type ArgExpr = { ref: string } | { numeric: string; suffix: string }

export type ExtractJob =
  | {
      kind: 'app'
      root: string
      anamneseDomain: string
      prefsCore: string[]
      catalogs: { name: string; builder: string; args: Record<string, ArgExpr> }[]
    }
  | { kind: 'mastra'; root: string; schemas: { name: string; file: string; mode: 'import' | 'slice' }[] }
  /** Roda o `parseTreino` real do Mastra sobre um markdown de prova (checagem `output-schema`). */
  | { kind: 'parse'; root: string; parser: string; markdown: string }
  /**
   * Importa módulos de dados (caminhos relativos à raiz) e devolve os exports
   * serializáveis de cada um; `calls` chama funções puras exportadas com args JSON
   * (ex.: `chooseVariation(freq, tempo, semana)` dos scripts de musculação).
   */
  | { kind: 'modules'; root: string; files: string[]; calls?: ModuleCall[] }

export type ModuleCall = { file: string; fn: string; args: unknown[] }

export interface ModulesExtract {
  /** arquivo → export → valor (só o que sobrevive a JSON). */
  exports: Record<string, Record<string, unknown>>
  calls: (ModuleCall & { result?: unknown; error?: string })[]
  errors: string[]
}

export interface AppExtract {
  /** Exports serializáveis do domínio do anamnese-core (opções, `*Catalogs`, `RUNNING_TESTS`…). */
  exports: Record<string, unknown>
  /** Catálogos de preferências do white-label, montados com os builders do plan-core. */
  catalogs: Record<string, PrefItem[]>
  errors: string[]
}

export interface MastraExtract {
  schemas: Record<string, ZodDesc>
  errors: string[]
}

const req = createRequire(import.meta.url)
const TSX_CLI = req.resolve('tsx/cli')
const WORKER = fileURLToPath(new URL('./extract-worker.ts', import.meta.url))

/** Roda o worker com cwd em `root`; rejeita com o stderr se falhar ou estourar o teto. */
export function runWorker<T>(job: ExtractJob): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, WORKER], { cwd: job.root, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`extração ${job.kind} em ${job.root}: passou de ${extractTimeoutMs()}ms`))
    }, extractTimeoutMs())
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (err += c))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`extração ${job.kind} em ${job.root} falhou: ${err.trim().split('\n').slice(0, 6).join('\n')}`))
      try {
        resolve(JSON.parse(out) as T)
      } catch {
        reject(new Error(`extração ${job.kind} em ${job.root}: saída inválida`))
      }
    })
    child.stdin.end(JSON.stringify(job))
  })
}

export interface PrefsCatalogDecl {
  builder: string
  args: Record<string, ArgExpr>
}

/**
 * Lê do `preferences-catalog.ts` do white-label quais listas cada catálogo passa ao
 * builder: `export const X: PreferenceItem[] = buildY({ chave, chave: export, chave: numericOptions(export, "sufixo") })`.
 */
export function prefsCatalogDecls(src: string): Record<string, PrefsCatalogDecl> {
  const out: Record<string, PrefsCatalogDecl> = {}
  for (const m of src.matchAll(/export\s+const\s+(\w+)\s*:\s*PreferenceItem\[\]\s*=\s*(build\w+)\s*\(/g)) {
    const obj = blockAt(src, m.index + m[0].length - 1, '{')
    if (!obj) continue
    const args: Record<string, ArgExpr> = {}
    for (const entry of splitTop(obj)) {
      const kv = /^(\w+)\s*(?::\s*([\s\S]+))?$/.exec(entry)
      if (!kv) continue
      const [, key, value = key] = kv
      const num = /^numericOptions\(\s*(\w+)\s*,\s*["']([^"']*)["']\s*\)$/.exec(value.trim())
      args[key] = num ? { numeric: num[1], suffix: num[2] } : { ref: value.trim() }
    }
    out[m[1]] = { builder: m[2], args }
  }
  return out
}

export interface AppSnapshot extends AppExtract {
  /** Declaração estática dos catálogos (qual export cada um usa por chave). */
  decls: Record<string, PrefsCatalogDecl>
}

export async function extractApp(root: string): Promise<AppSnapshot> {
  const src = await read(root, APP.prefsWhiteLabel)
  const decls = src ? prefsCatalogDecls(src) : {}
  const res = await runWorker<AppExtract>({
    kind: 'app',
    root,
    anamneseDomain: APP.anamneseDomain,
    prefsCore: APP.prefsCore,
    catalogs: Object.entries(decls).map(([name, d]) => ({ name, ...d })),
  })
  if (!src) res.errors.push(`${APP.prefsWhiteLabel} não encontrado`)
  return { ...res, decls }
}

export async function extractMastra(root: string): Promise<MastraExtract> {
  const schemas = Object.values(PRODUCTS).map((p) => ({ name: p.mastra.schema, file: p.mastra.schemaFile, mode: p.mastra.schemaMode }))
  schemas.push({ name: 'WorkoutSchema', file: MASTRA.outputSchema, mode: 'import' }, { name: 'ExerciseSchema', file: MASTRA.outputSchema, mode: 'import' })
  return runWorker<MastraExtract>({ kind: 'mastra', root, schemas })
}

/** Snapshot extraído dos repos: reaproveitado entre produtos e checagens de uma mesma rodada. */
export interface Snapshot {
  app: AppSnapshot
  mastra: MastraExtract
}

export async function snapshot(roots: { app: string; mastra: string }): Promise<Snapshot> {
  const [app, mastra] = await Promise.all([extractApp(roots.app), extractMastra(roots.mastra)])
  return { app, mastra }
}
