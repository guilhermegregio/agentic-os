// O `json` do run como o app vai ler (`microcycle.parsed_data` → `ParsedWorkout`). Confere
// o formato antes de entregar aos cards: o que não bate vira problema legível (caminho +
// o que veio), nunca exceção no meio da tela.
import type { PlanWorkout, Run } from '~/lib/types'

export type Section = 'warmup' | 'workouts' | 'mobility'
export const SECTIONS: Section[] = ['warmup', 'workouts', 'mobility']

export type Problem = { path: string; message: string }

export type DayTab = { sessionDay: number; name: string }

export type CheckedPlan = {
  /** Dias de `workouts` que dá para abrir (sessionDay válido, sem repetição). */
  days: DayTab[]
  /** Seções presentes e em lista (o app só lê `workouts`; as outras são prévia). */
  sections: Section[]
  /** Problemas do formato; `byDay` separa os que impedem só um dia. */
  problems: Problem[]
  byDay: Map<number, Problem[]>
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'lista' : typeof v === 'string' ? `"${v.slice(0, 40)}"` : typeof v)
const scalar = (v: unknown) => v === undefined || v === null || typeof v === 'string' || typeof v === 'number'

function checkWorkout(w: unknown, path: string, out: Problem[]) {
  if (!isObj(w)) return out.push({ path, message: `esperado um treino (objeto), veio ${kind(w)}` })
  const day = w.sessionDay
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 7)
    out.push({ path: `${path}.sessionDay`, message: `esperado inteiro de 1 a 7 (a página do app dá 404 fora disso), veio ${kind(day)}` })
  if (w.name !== undefined && typeof w.name !== 'string') out.push({ path: `${path}.name`, message: `esperado texto, veio ${kind(w.name)}` })
  if (!Array.isArray(w.exercises)) return out.push({ path: `${path}.exercises`, message: `esperado lista de exercícios, veio ${kind(w.exercises)}` })
  w.exercises.forEach((e: unknown, i: number) => {
    const p = `${path}.exercises[${i}]`
    if (!isObj(e)) return out.push({ path: p, message: `esperado exercício (objeto), veio ${kind(e)}` })
    const shown = (typeof e.name_br === 'string' && e.name_br.trim()) || (typeof e.name === 'string' && e.name.trim())
    if (!shown) out.push({ path: `${p}.name`, message: `exercício sem nome (name/name_br), veio ${kind(e.name)}` })
    for (const k of ['sets', 'reps', 'rest', 'pse', 'rer'] as const)
      if (!scalar(e[k])) out.push({ path: `${p}.${k}`, message: `esperado texto ou número, veio ${kind(e[k])}` })
  })
}

export function checkPlan(json: unknown): CheckedPlan {
  const problems: Problem[] = []
  const byDay = new Map<number, Problem[]>()
  if (!isObj(json)) return { days: [], sections: [], problems: [{ path: 'json', message: `esperado o plano (objeto com workouts), veio ${kind(json)}` }], byDay }
  if (!Array.isArray(json.workouts) || !json.workouts.length)
    return { days: [], sections: [], problems: [{ path: 'json.workouts', message: `esperado lista de treinos (o app lê parsed_data.workouts), veio ${kind(json.workouts)}` }], byDay }

  const days: DayTab[] = []
  json.workouts.forEach((w: unknown, i: number) => {
    const local: Problem[] = []
    checkWorkout(w, `json.workouts[${i}]`, local)
    const day = isObj(w) && typeof w.sessionDay === 'number' && Number.isInteger(w.sessionDay) ? w.sessionDay : null
    if (day !== null && days.some((d) => d.sessionDay === day))
      local.push({ path: `json.workouts[${i}].sessionDay`, message: `sessionDay ${day} repetido — o app abre só o primeiro` })
    else if (day !== null && day >= 1 && day <= 7) days.push({ sessionDay: day, name: isObj(w) && typeof w.name === 'string' ? w.name : `Dia ${day}` })
    if (day !== null && local.length) byDay.set(day, [...(byDay.get(day) ?? []), ...local])
    problems.push(...local)
  })
  const sections = SECTIONS.filter((s) => s === 'workouts' || (Array.isArray(json[s]) && (json[s] as unknown[]).length))
  for (const s of sections.filter((x) => x !== 'workouts'))
    (json[s] as unknown[]).forEach((w, i) => checkWorkout(w, `json.${s}[${i}]`, problems))
  return { days, sections, problems, byDay }
}

/** Treino de um dia numa seção (já sabendo que o formato foi conferido). */
export function workoutOf(run: Pick<Run, 'json'>, section: Section, sessionDay: number): PlanWorkout | null {
  const list = (run.json as unknown as Record<string, unknown>)?.[section]
  if (!Array.isArray(list)) return null
  return (list as PlanWorkout[]).find((w) => w?.sessionDay === sessionDay) ?? null
}

// --- instruções do exercício: markdown → JSON → card -------------------------------

export type InstructionGap = { line: string; text: string }

export type InstructionsReport = {
  /** Técnica/observação entre parênteses no fim da linha do markdown que não está no JSON. */
  lost: InstructionGap[]
  /** Exercícios com `instructions` no JSON: o card do app lê `notes`, então não mostra. */
  hidden: { name: string; instructions: string }[]
}

// "A. Remada Curvada Barra - 4x6 - RIR 3 - Descanso: 150s (Tempo Training 4-1-1-0)"
const EX_LINE = /^(?:[A-Z]\d*\.|\[[A-Z]\d+-[A-Z]\d+\])\s.*\(([^()]+)\)\s*$/

export function instructionsReport(dayMarkdown: string, workout: PlanWorkout | null): InstructionsReport {
  const exercises = workout?.exercises ?? []
  const all = exercises.map((e) => e.instructions ?? '').join('\n')
  const lost: InstructionGap[] = []
  for (const raw of dayMarkdown.split('\n')) {
    const line = raw.trim()
    const m = EX_LINE.exec(line)
    if (m && !all.includes(m[1].trim())) lost.push({ line, text: m[1].trim() })
  }
  const hidden = exercises
    .filter((e) => e.instructions?.trim() && !(e as { notes?: string }).notes?.trim())
    .map((e) => ({ name: e.name_br || e.name, instructions: e.instructions }))
  return { lost, hidden }
}
