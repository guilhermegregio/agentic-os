// Worker de extração: roda via `tsx` num subprocesso com cwd na raiz de um repo NXT,
// importa só módulos puros (catálogos da anamnese, builders das preferências, schemas
// zod) e devolve JSON no stdout. Nada aqui escreve em disco.
//
// Entrada: um `ExtractJob` em JSON no stdin. Saída: `AppExtract`, `MastraExtract` ou o
// `WorkoutPlan` do `parseTreino` (job `parse`).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { constInit } from './source.js'
import type { AppExtract, ExtractJob, MastraExtract, ModulesExtract, PrefItem, ZodDesc } from './extract.js'

const load = (root: string, rel: string) => import(pathToFileURL(join(root, rel)).href) as Promise<Record<string, unknown>>

/** Só o que sobrevive a JSON (listas de opções, catálogos); funções somem. */
function jsonSafe(mod: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(mod)) {
    if (typeof v === 'function' || v === undefined) continue
    try {
      out[k] = JSON.parse(JSON.stringify(v))
    } catch {
      /* não serializável: fora */
    }
  }
  return out
}

async function app(job: Extract<ExtractJob, { kind: 'app' }>): Promise<AppExtract> {
  const errors: string[] = []
  const domain = await load(job.root, job.anamneseDomain)
  const builders: Record<string, unknown> = {}
  for (const rel of job.prefsCore) {
    try {
      Object.assign(builders, await load(job.root, rel))
    } catch (e) {
      errors.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const catalogs: Record<string, PrefItem[]> = {}
  for (const c of job.catalogs) {
    const build = builders[c.builder]
    if (typeof build !== 'function') {
      errors.push(`${c.name}: builder ${c.builder} não encontrado`)
      continue
    }
    const opts: Record<string, unknown> = {}
    for (const [k, a] of Object.entries(c.args)) {
      const v = domain['ref' in a ? a.ref : a.numeric]
      if (v === undefined) errors.push(`${c.name}.${k}: ${'ref' in a ? a.ref : a.numeric} não exportado pelo anamnese-core`)
      opts[k] = 'ref' in a ? v : ((v as string[] | undefined) ?? []).map((id) => ({ id, label: `${id} ${a.suffix}` }))
    }
    catalogs[c.name] = JSON.parse(JSON.stringify((build as (o: unknown) => unknown)(opts)))
  }
  return { exports: jsonSafe(domain), catalogs, errors }
}

/** Zod (v3 e v4) → descrição serializável, o que basta para comparar vocabulários. */
function describe(s: unknown): ZodDesc {
  const any = s as { _def?: Record<string, any>; _zod?: { def: Record<string, any> } }
  const v3 = any?._def?.typeName ? any._def : null
  if (v3) {
    const d = v3
    switch (d.typeName) {
      case 'ZodObject': {
        const shape = typeof d.shape === 'function' ? d.shape() : d.shape
        return { type: 'object', shape: Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, describe(v)])) }
      }
      case 'ZodEnum':
        return { type: 'enum', values: [...d.values] }
      case 'ZodNativeEnum':
        return { type: 'enum', values: Object.values(d.values).map(String) }
      case 'ZodString':
        return { type: 'string' }
      case 'ZodBoolean':
        return { type: 'boolean' }
      case 'ZodNumber': {
        const out: ZodDesc = { type: 'number' }
        for (const c of d.checks ?? []) {
          if (c.kind === 'int') out.int = true
          if (c.kind === 'min') out.min = c.inclusive === false ? c.value + 1 : c.value
          if (c.kind === 'max') out.max = c.inclusive === false ? c.value - 1 : c.value
        }
        return out
      }
      case 'ZodLiteral':
        return { type: 'literal', value: d.value }
      case 'ZodArray':
        return { type: 'array', element: describe(d.type) }
      case 'ZodUnion':
        return { type: 'union', options: d.options.map(describe) }
      case 'ZodOptional':
      case 'ZodNullable':
        return { ...describe(d.innerType), optional: true }
      case 'ZodDefault':
        return { ...describe(d.innerType), hasDefault: true }
      case 'ZodEffects':
        return describe(d.schema)
      case 'ZodPipeline':
        return describe(d.in)
      case 'ZodAny':
      case 'ZodUnknown':
        return { type: 'any' }
      default:
        return { type: 'unknown', name: d.typeName }
    }
  }
  const d = any?._zod?.def
  if (!d) return { type: 'unknown', name: typeof s }
  switch (d.type) {
    case 'object':
      return { type: 'object', shape: Object.fromEntries(Object.entries(d.shape).map(([k, v]) => [k, describe(v)])) }
    case 'enum':
      return { type: 'enum', values: Object.values(d.entries).map(String) }
    case 'string':
      return { type: 'string' }
    case 'boolean':
      return { type: 'boolean' }
    case 'number': {
      const out: ZodDesc = { type: 'number' }
      if (d.format === 'safeint') out.int = true
      for (const c of d.checks ?? []) {
        const cd = c._zod?.def ?? {}
        if (cd.check === 'greater_than') out.min = cd.inclusive ? cd.value : cd.value + 1
        if (cd.check === 'less_than') out.max = cd.inclusive ? cd.value : cd.value - 1
      }
      return out
    }
    case 'literal':
      return { type: 'literal', value: d.values[0] }
    case 'array':
      return { type: 'array', element: describe(d.element) }
    case 'union':
      return { type: 'union', options: d.options.map(describe) }
    case 'optional':
    case 'nullable':
      return { ...describe(d.innerType), optional: true }
    case 'default':
      return { ...describe(d.innerType), hasDefault: true }
    case 'pipe':
      return describe(d.out?._zod?.def?.type === 'transform' ? d.in : d.out)
    case 'any':
    case 'unknown':
      return { type: 'any' }
    default:
      return { type: 'unknown', name: String(d.type) }
  }
}

async function mastra(job: Extract<ExtractJob, { kind: 'mastra' }>): Promise<MastraExtract> {
  const errors: string[] = []
  const schemas: Record<string, ZodDesc> = {}
  for (const s of job.schemas) {
    try {
      if (s.mode === 'import') {
        const mod = await load(job.root, s.file)
        if (!mod[s.name]) throw new Error(`${s.name} não exportado`)
        schemas[s.name] = describe(mod[s.name])
      } else {
        // Recorta `const <name> = z.object({...})` e avalia só a expressão, com o zod do
        // próprio repo — sem importar o workflow (que puxa @mastra/core e o banco).
        const file = join(job.root, s.file)
        const expr = constInit(readFileSync(file, 'utf8'), s.name)
        if (!expr) throw new Error(`${s.name} não encontrado em ${s.file}`)
        const z = await import(pathToFileURL(createRequire(file).resolve('zod')).href)
        schemas[s.name] = describe(new Function('z', `return (${expr})`)(z.z ?? z.default ?? z))
      }
    } catch (e) {
      errors.push(`${s.file} ${s.name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { schemas, errors }
}

/** Exports serializáveis de módulos de dados + chamadas a funções puras (regras dos scripts). */
async function modules(job: Extract<ExtractJob, { kind: 'modules' }>): Promise<ModulesExtract> {
  const out: ModulesExtract = { exports: {}, calls: [], errors: [] }
  const loaded: Record<string, Record<string, unknown>> = {}
  for (const rel of new Set([...job.files, ...(job.calls ?? []).map((c) => c.file)])) {
    try {
      loaded[rel] = await load(job.root, rel)
      if (job.files.includes(rel)) out.exports[rel] = jsonSafe(loaded[rel])
    } catch (e) {
      out.errors.push(`${rel}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  for (const c of job.calls ?? []) {
    const fn = loaded[c.file]?.[c.fn]
    if (typeof fn !== 'function') {
      out.calls.push({ ...c, error: `${c.fn} não exportado por ${c.file}` })
      continue
    }
    try {
      const r = (fn as (...a: unknown[]) => unknown)(...c.args)
      out.calls.push({ ...c, result: r === undefined ? undefined : JSON.parse(JSON.stringify(r)) })
    } catch (e) {
      out.calls.push({ ...c, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return out
}

let input = ''
/** `parseTreino(markdown)` do próprio repo: o JSON que o markdown vira de verdade. */
async function parse(job: Extract<ExtractJob, { kind: 'parse' }>): Promise<unknown> {
  const mod = await load(job.root, job.parser)
  if (typeof mod.parseTreino !== 'function') throw new Error(`${job.parser} não exporta parseTreino`)
  return JSON.parse(JSON.stringify((mod.parseTreino as (md: string) => unknown)(job.markdown)))
}

process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => (input += c))
process.stdin.on('end', async () => {
  try {
    const job = JSON.parse(input) as ExtractJob
    const out =
      job.kind === 'app' ? await app(job) : job.kind === 'parse' ? await parse(job) : job.kind === 'modules' ? await modules(job) : await mastra(job)
    // sai explicitamente: um módulo importado pode deixar handle aberto no event loop
    process.stdout.write(JSON.stringify(out), () => process.exit(0))
  } catch (e) {
    process.stderr.write(e instanceof Error ? (e.stack ?? e.message) : String(e))
    process.exit(1)
  }
})
