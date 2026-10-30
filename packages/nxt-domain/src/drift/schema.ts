// Formato de saída: o `WorkoutPlanSchema` do Mastra (o que vira `parsed_data`) × o
// `ParsedWorkout`/`ParsedExercise` que os cards do app leem — e se as instruções do
// exercício (técnica/tempo) sobrevivem ao `treino-parser` e chegam ao card.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runWorker, type Snapshot, type ZodDesc } from '../extract.js'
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

/**
 * Campos que os cards leem com outro nome (`WorkoutView`: `instructions: ex.notes`). O
 * Mastra mandar só a chave dele = o conteúdo nunca aparece no card: vermelho, não aviso.
 */
const CARD_ALIASES: Record<string, Record<string, string>> = { exercise: { instructions: 'notes' } }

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
  for (const k of Object.keys(zod.shape)) {
    if (ts[k]) continue
    const alias = CARD_ALIASES[what]?.[k]
    if (alias && ts[alias] && !zod.shape[alias]) errors.push(`${what}.${k}: o Mastra manda em \`${k}\`, os cards leem \`${alias}\` — as instruções do exercício não aparecem no card`)
    else warnings.push(`${what}.${k}: o Mastra manda, os cards não leem`)
  }
}

const TREINO_PARSER = 'apps/nxt-agents/src/lib/treino-parser.ts'
const PROBE_TECHNIQUE = 'Tempo Training 4-1-1-0'
/** Uma linha como a que os scripts escrevem, com a técnica entre parênteses no fim. */
const PROBE_MD = [
  '# Semana 1 - Acumulação',
  '',
  '- 4x por semana',
  '- variação 1 - Upper Lower - upper-lower',
  '- tempo 60 min por sessão',
  '',
  '## DIA A - Segunda - UPPER A - foco: Força (sessionDay=1)',
  '',
  '### Exercícios',
  '',
  `A. Supino Reto Barra - 4x6 - RIR 3 - Descanso: 150s (${PROBE_TECHNIQUE})`,
  '',
].join('\n')

/** Roda o `parseTreino` real na linha de prova: a técnica do markdown chega ao JSON? */
async function probeTechnique(root: string, errors: string[], warnings: string[]) {
  if (!existsSync(join(root, TREINO_PARSER))) return warnings.push(`${TREINO_PARSER} não encontrado: perda de técnica no JSON não conferida`)
  try {
    const plan = await runWorker<{ workouts?: { exercises?: { instructions?: string }[] }[] }>({ kind: 'parse', root, parser: TREINO_PARSER, markdown: PROBE_MD })
    const ex = plan.workouts?.[0]?.exercises?.[0]
    if (!ex) return warnings.push(`treino-parser: a linha de prova não virou exercício`)
    if (!ex.instructions?.includes(PROBE_TECHNIQUE))
      errors.push(`treino-parser: "(${PROBE_TECHNIQUE})" no fim da linha do exercício some do JSON (instructions = "${ex.instructions ?? ''}")`)
  } catch (e) {
    warnings.push(`treino-parser: prova não rodou (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`)
  }
}

export async function outputSchema(roots: Roots, snap: Snapshot): Promise<Check> {
  const src = (await read(roots.app, APP.workoutData)) ?? ''
  const errors: string[] = []
  const warnings: string[] = []
  compare('workout', snap.mastra.schemas.WorkoutSchema, tsTypeFields(src, 'ParsedWorkout'), errors, warnings)
  compare('exercise', snap.mastra.schemas.ExerciseSchema, tsTypeFields(src, 'ParsedExercise'), errors, warnings)
  await probeTechnique(roots.mastra, errors, warnings)
  return {
    id: 'output-schema',
    title: 'Formato de saída × cards do app',
    ok: errors.length === 0,
    summary: errors.length
      ? `${errors.length} problema(s) entre o JSON do Mastra e os cards (campo exigido, instrução que não chega ao card)`
      : `${MASTRA.outputSchema.split('/').pop()} compatível com ParsedWorkout${warnings.length ? ` (${warnings.length} aviso(s))` : ''}`,
    details: [...errors, ...warnings.map((w) => `aviso: ${w}`)],
  }
}
