// "O resultado segue o formato dos cards": o `json` do run contra o `WorkoutSchema` /
// `ExerciseSchema` do Mastra (`workout-plan-schema.ts`, lidos pelo `snapshot` do
// nxt-domain na versão do run) e contra o que os cards do app exigem do `ParsedWorkout`
// (`workouts[]` com `sessionDay` 1–7 único e exercícios com nome).
import type { Snapshot } from '@agentic-os/nxt-domain'

export type ZodDesc = Snapshot['mastra']['schemas'][string]

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'lista' : typeof v === 'string' ? `"${v.slice(0, 30)}"` : typeof v)

/** Valida `value` contra a descrição serializada de um schema zod; devolve os problemas com o caminho. */
export function checkZod(d: ZodDesc | undefined, value: unknown, path: string, out: string[]): void {
  if (!d) return
  if (value === undefined) {
    if (!d.optional && !d.hasDefault) out.push(`${path}: obrigatório`)
    return
  }
  switch (d.type) {
    case 'object':
      if (!isObj(value)) return void out.push(`${path}: esperado objeto, veio ${kind(value)}`)
      for (const [k, sub] of Object.entries(d.shape ?? {})) checkZod(sub, value[k], `${path}.${k}`, out)
      return
    case 'array':
      if (!Array.isArray(value)) return void out.push(`${path}: esperado lista, veio ${kind(value)}`)
      if (d.min != null && value.length < d.min) out.push(`${path}: esperado ao menos ${d.min} item(ns), veio ${value.length}`)
      value.forEach((v, i) => checkZod(d.element, v, `${path}[${i}]`, out))
      return
    case 'string':
      if (typeof value !== 'string') return void out.push(`${path}: esperado texto, veio ${kind(value)}`)
      if (d.min != null && value.length < d.min) out.push(`${path}: texto vazio`)
      return
    case 'number':
      if (typeof value !== 'number' || Number.isNaN(value)) return void out.push(`${path}: esperado número, veio ${kind(value)}`)
      if (d.int && !Number.isInteger(value)) out.push(`${path}: esperado inteiro, veio ${value}`)
      if (d.min != null && value < d.min) out.push(`${path}: mínimo ${d.min}, veio ${value}`)
      if (d.max != null && value > d.max) out.push(`${path}: máximo ${d.max}, veio ${value}`)
      return
    case 'boolean':
      if (typeof value !== 'boolean') out.push(`${path}: esperado booleano, veio ${kind(value)}`)
      return
    case 'enum':
      if (!d.values?.includes(String(value))) out.push(`${path}: esperado ${d.values?.join(' | ')}, veio ${kind(value)}`)
      return
    case 'literal':
      if (value !== d.value) out.push(`${path}: esperado ${JSON.stringify(d.value)}, veio ${kind(value)}`)
      return
    case 'union': {
      const ok = (d.options ?? []).some((o) => {
        const tmp: string[] = []
        checkZod(o, value, path, tmp)
        return !tmp.length
      })
      if (!ok) out.push(`${path}: não casa com nenhuma das opções, veio ${kind(value)}`)
      return
    }
    default:
      return
  }
}

const SECTIONS = ['warmup', 'workouts', 'mobility'] as const

/** O que os cards do app (`pickMicrocycleWorkout` → `ParsedWorkout`) precisam para abrir cada dia. */
export function checkCards(json: unknown, out: string[]): void {
  if (!isObj(json)) return void out.push(`json: esperado o plano (objeto com workouts), veio ${kind(json)}`)
  if (!Array.isArray(json.workouts) || !json.workouts.length) return void out.push(`json.workouts: esperado lista de treinos (o app lê parsed_data.workouts), veio ${kind(json.workouts)}`)
  for (const s of SECTIONS) {
    const list = json[s]
    if (list === undefined && s !== 'workouts') continue
    if (!Array.isArray(list)) {
      out.push(`json.${s}: esperado lista, veio ${kind(list)}`)
      continue
    }
    const seen = new Set<number>()
    list.forEach((w: unknown, i: number) => {
      const p = `json.${s}[${i}]`
      if (!isObj(w)) return void out.push(`${p}: esperado treino (objeto), veio ${kind(w)}`)
      const day = w.sessionDay
      if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 7) out.push(`${p}.sessionDay: esperado inteiro de 1 a 7 (o app dá 404 fora disso), veio ${kind(day)}`)
      else if (seen.has(day)) out.push(`${p}.sessionDay: ${day} repetido — o app abre só o primeiro`)
      else seen.add(day)
      if (!Array.isArray(w.exercises)) return void out.push(`${p}.exercises: esperado lista de exercícios, veio ${kind(w.exercises)}`)
      w.exercises.forEach((e: unknown, j: number) => {
        const shown = isObj(e) && ((typeof e.name_br === 'string' && e.name_br.trim()) || (typeof e.name === 'string' && e.name.trim()))
        if (!shown) out.push(`${p}.exercises[${j}]: exercício sem nome (name/name_br)`)
      })
    })
  }
}

export type FormatResult = { ok: boolean; checked: string; problems: string[] }

/**
 * Formato do run. Musculação: schema do Mastra + cards. Outros produtos (o JSON é o
 * microciclo do motor): só o que os cards exigem. Sem o snapshot, os cards e um aviso.
 */
export function checkFormat(json: unknown, schemas: Record<string, ZodDesc> | null, opts: { mastraSchema: boolean; snapshotError?: string }): FormatResult {
  const problems: string[] = []
  checkCards(json, problems)
  const parts = ['cards do app (ParsedWorkout)']
  if (opts.mastraSchema && schemas?.WorkoutSchema && isObj(json)) {
    parts.unshift('WorkoutSchema/ExerciseSchema do Mastra')
    for (const s of SECTIONS) {
      const list = json[s]
      if (Array.isArray(list)) list.forEach((w, i) => checkZod(schemas.WorkoutSchema, w, `json.${s}[${i}]`, problems))
    }
  }
  const checked = parts.join(' + ') + (opts.mastraSchema && !schemas?.WorkoutSchema ? ` (schema do Mastra não lido: ${opts.snapshotError ?? 'WorkoutSchema ausente'})` : '')
  return { ok: problems.length === 0, checked, problems: [...new Set(problems)] }
}
