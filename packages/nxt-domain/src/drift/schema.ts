// Formato de saída: o `WorkoutPlanSchema` do Mastra (o que vira `parsed_data`) × o
// `ParsedWorkout`/`ParsedExercise` que os cards do app leem.
import type { Snapshot, ZodDesc } from '../extract.js'
import { APP, MASTRA } from '../products.js'
import type { Roots } from '../registry.js'
import { blockAt, read } from '../source.js'
import type { DriftCheck } from '../types.js'

type Check = Omit<DriftCheck, 'checkedAt'>

export interface TsField {
  optional: boolean
  type: string
}

/** Campos de `export type <name> = { campo?: tipo; … }` (um nível). */
export function tsTypeFields(src: string, name: string): Record<string, TsField> | null {
  const m = new RegExp(`type\\s+${name}\\s*=\\s*`).exec(src)
  if (!m) return null
  const body = blockAt(src, m.index + m[0].length, '{')
  if (!body) return null
  const out: Record<string, TsField> = {}
  for (const f of body.slice(1, -1).matchAll(/(\w+)(\?)?\s*:\s*([^;\n]+)/g)) out[f[1]] = { optional: !!f[2], type: f[3].trim() }
  return out
}

const zodBase = (d: ZodDesc): string => {
  if (d.type === 'enum' || d.type === 'literal') return typeof d.value === 'number' ? 'number' : 'string'
  if (d.type === 'array') return 'array'
  return d.type
}

function compare(what: string, zod: ZodDesc | undefined, ts: Record<string, TsField> | null, errors: string[], warnings: string[]) {
  if (!zod?.shape) return errors.push(`${what}: schema do Mastra não lido`)
  if (!ts) return errors.push(`${what}: tipo do app não encontrado`)
  for (const [k, f] of Object.entries(ts)) {
    const z = zod.shape[k]
    if (!z) {
      if (!f.optional) errors.push(`${what}.${k}: o app exige e o Mastra não manda`)
      continue
    }
    const base = zodBase(z)
    if (base !== 'array' && base !== 'object' && base !== 'any' && !f.type.includes(base))
      warnings.push(`${what}.${k}: Mastra manda ${base}, o app espera ${f.type}`)
  }
  for (const k of Object.keys(zod.shape)) if (!ts[k]) warnings.push(`${what}.${k}: o Mastra manda, os cards não leem`)
}

export async function outputSchema(roots: Roots, snap: Snapshot): Promise<Check> {
  const src = (await read(roots.app, APP.workoutData)) ?? ''
  const errors: string[] = []
  const warnings: string[] = []
  compare('workout', snap.mastra.schemas.WorkoutSchema, tsTypeFields(src, 'ParsedWorkout'), errors, warnings)
  compare('exercise', snap.mastra.schemas.ExerciseSchema, tsTypeFields(src, 'ParsedExercise'), errors, warnings)
  return {
    id: 'output-schema',
    title: 'Formato de saída × cards do app',
    ok: errors.length === 0,
    summary: errors.length
      ? `${errors.length} campo(s) que os cards exigem não vêm do Mastra`
      : `${MASTRA.outputSchema.split('/').pop()} compatível com ParsedWorkout${warnings.length ? ` (${warnings.length} aviso(s))` : ''}`,
    details: [...errors, ...warnings.map((w) => `aviso: ${w}`)],
  }
}
