// Checagens das regras dos geradores:
//   rules-parity — cada cópia contra a referência (fonte única ou, sem ela, o script)
//   cycle-weeks  — semanas do ciclo: regra × script (SEMANA_MAX/clamp) × zod do Mastra × macrociclo do n8n
// Só leitura. O check reporta; quem corrige divergência é um trabalho.
import { REPO_NAMES, type Roots } from '../registry.js'
import { compareRules, rulesParity, type CopyCounts, type CopyId, type RulesParity } from '../rules/parity.js'
import type { RulesReader } from '../rules/resolve.js'
import { GENERATORS } from '../rules/generators.js'
import { constInit, fnBody, read } from '../source.js'
import type { DriftCheck } from '../types.js'

type Check = Omit<DriftCheck, 'checkedAt'>

const COPY_LABEL: Record<CopyId, string> = { skill: 'skill', script: 'script', lesao: 'lesão', video: 'vídeo', validador: 'validador', n8n: 'n8n' }
const countText = (n: CopyCounts) => `${n.ok} ✓ · ${n.diff} ✕ · ${n.missing} —`
const MAX_NAMES = 20
const listText = (names: string[]) => (names.length > MAX_NAMES ? `${names.slice(0, MAX_NAMES).join(', ')} e mais ${names.length - MAX_NAMES}` : names.join(', '))
const isDivergent = (p: RulesParity) => p.divergent > 0 || !!p.sourceErrors?.length

export const RULES_PARITY_TITLE = 'Regras: cópias × fonte única (ou script)'
export const CYCLE_WEEKS_TITLE = 'Semanas do ciclo: regra × script × Mastra × n8n'

/** Linhas de detalhe de um gerador (exportado para os testes). */
export function parityLines(label: string, p: RulesParity, scriptVsSkill?: RulesParity): string[] {
  const against = p.origin === 'script' ? 'o script (sem fonte única)' : 'a fonte única'
  const counts = p.copies.filter((c) => !(p.origin === 'script' && c === 'script')).map((c) => `${COPY_LABEL[c]} ${countText(p.counts[c]!)}`)
  const out = [`${label} contra ${against}: ${counts.length ? counts.join('; ') : 'só o script, nenhuma outra cópia para comparar'}`]
  if (p.sourceErrors?.length) out.push(`${label}: rules.json inválido — ${p.sourceErrors.slice(0, 3).join(' | ')}${p.sourceErrors.length > 3 ? ` (+${p.sourceErrors.length - 3})` : ''}`)
  const refName = p.origin === 'script' ? 'no script' : 'na fonte única'
  for (const c of ['skill', 'script'] as CopyId[]) {
    const extra = p.exercises.filter((e) => e.extraIn?.includes(c)).map((e) => e.name)
    if (extra.length) out.push(`${label}: exercícios na ${c} e não ${refName} (${extra.length}): ${listText(extra)}`)
  }
  const missingSkill = p.exercises.filter((e) => !e.extraIn && e.seals.skill?.state === 'missing').map((e) => e.name)
  if (missingSkill.length) out.push(`${label}: exercícios ${refName} e não na skill (${missingSkill.length}): ${listText(missingSkill)}`)
  if (scriptVsSkill) out.push(`${label}: script × skill: ${scriptVsSkill.divergent} regra(s) divergente(s)`)
  const where = new Map<string, string[]>()
  for (const x of p.outsideCurated) if (!x.where.endsWith(':lista curada')) where.set(x.name, [...(where.get(x.name) ?? []), x.where])
  const off = [...where].map(([name, w]) => `${name} (${w[0]}${w.length > 1 ? ` +${w.length - 1}` : ''})`)
  if (off.length) out.push(`${label}: fora da lista curada (${off.length}): ${listText(off)}`)
  return out
}

/** rules-parity: por gerador, iguais/divergentes/ausentes em cada cópia. Um gerador por vez (memória). */
export async function rulesParityCheck(reader: RulesReader): Promise<Check> {
  const details: string[] = []
  const divergent: string[] = []
  let failed = 0
  let rules = 0
  for (const g of GENERATORS) {
    try {
      const p = await rulesParity(reader, g.id)
      let svs: RulesParity | undefined
      if (p.origin === 'fonte-unica') {
        const c = await reader.copies(g.id)
        svs = compareRules({ rules: c.script, origin: 'script' }, { script: c.script, skill: c.skill })
      }
      details.push(...parityLines(g.label, p, svs))
      if (isDivergent(p) || (svs && svs.divergent > 0)) {
        divergent.push(g.label)
        rules += p.divergent
      }
    } catch (e) {
      failed++
      details.push(`${g.label}: não deu para comparar — ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
    }
  }
  const ok = !divergent.length && !failed
  const summary = ok
    ? `as cópias dos ${GENERATORS.length} geradores batem com a referência`
    : [
        divergent.length ? `${divergent.length} de ${GENERATORS.length} geradores com cópia divergente (${rules} regras)` : '',
        failed ? `${failed} gerador(es) sem comparação` : '',
      ]
        .filter(Boolean)
        .join('; ')
  return { id: 'rules-parity', title: RULES_PARITY_TITLE, ok, summary, details }
}

// ---------------------------------------------------------------------------
// cycle-weeks
// ---------------------------------------------------------------------------

export const CYCLE_FILES = {
  generator: 'apps/nxt-agents/src/lib/microcycle-generator.ts',
  workflow: 'apps/nxt-agents/src/mastra/workflows/generate-microcycle-weight-training-free.ts',
  n8nMacro: 'apps/n8n-workflows/workflows/weight-training-free/nxt-app-weight-training-free-02-macrocycle-ai.json',
  n8nMicro: 'apps/n8n-workflows/workflows/weight-training-free/nxt-app-weight-training-free-05-microcycle-ai.json',
}

const LEVELS = [
  { level: 'iniciante', generator: 'nxt-lift-iniciante', label: 'iniciante' },
  { level: 'intermediario', generator: 'nxt-lift-intermediario', label: 'intermediário' },
  { level: 'avancado', generator: 'nxt-lift-avancado', label: 'avançado' },
]

export type Range = { min: number; max: number }

export type CycleWeeksInput = {
  levels: {
    label: string
    /** N da referência (fonte única ou script) e de onde veio. */
    rule: number | null
    ruleOrigin: 'fonte-unica' | 'script'
    /** `SEMANA_MAX` do nível no `microcycle-generator.ts`. */
    script: number | null
    /** Fases da referência por semana (para saber onde o clamp cai). */
    weeks: { week: number; phase: string; deload: boolean }[]
  }[]
  /** `clampSemana` volta para a S1 acima do limite? `null` = não lido. */
  clampWraps: boolean | null
  /** `semana` aceita pelo zod do workflow do Mastra. */
  mastra: Range | null
  /** Semanas do macrociclo no n8n. */
  n8n: Range | null
  /** O n8n repassa `semana: $json.week_number` para o Mastra. */
  n8nPassesWeek: boolean
  /** O que não deu para ler. */
  unread: string[]
}

const range = (r: Range | null) => (r ? (r.min === r.max ? `${r.max}` : `${r.min}–${r.max}`) : '—')
const num = (n: number | null) => (n === null ? '—' : String(n))

/** Regra pura do cycle-weeks (os testes de unidade chamam direto). */
export function cycleWeeks(i: CycleWeeksInput): Check {
  const problems: string[] = []
  const details: string[] = []
  const reach: string[] = []
  const tooLong = !!(i.n8n && i.mastra && i.n8n.max > i.mastra.max)

  details.push('semanas lado a lado — nível: regra · script (SEMANA_MAX) · Mastra (zod) · n8n (macrociclo) · acima do limite')
  for (const l of i.levels) {
    const n = l.rule ?? l.script
    let above = '—'
    if (n !== null && i.clampWraps !== null) {
      if (i.clampWraps) above = 'volta para a S1'
      else {
        const target = l.weeks.find((w) => w.week === n)
        above = `fica sempre na S${n}${target ? ` (${target.phase}${target.deload ? ', deload' : ''})` : ''} — não volta para a S1`
        // semanas que o Mastra aceita, passam do N e caem no clamp
        if (i.mastra && i.mastra.max > n && target?.deload) reach.push(`no ${l.label}, da S${n + 1} em diante cai sempre no deload`)
        if (i.n8n && i.n8n.max > n) problems.push(`${l.label}: acima da S${n} a semana não volta para a S1`)
      }
    }
    details.push(
      `${l.label}: regra ${num(l.rule)}${l.rule !== null ? ` (${l.ruleOrigin === 'script' ? 'do script' : 'fonte única'})` : ''} · script ${num(l.script)} · Mastra ${range(i.mastra)} · n8n ${range(i.n8n)} · ${above}`,
    )
    if (l.rule !== null && l.script !== null && l.rule !== l.script) problems.push(`${l.label}: a regra tem ${l.rule} semanas e o SEMANA_MAX do script ${l.script}`)
    if (n !== null && i.mastra && i.mastra.max !== n) problems.push(`${l.label}: o Mastra aceita até a S${i.mastra.max} e o ciclo tem ${n}`)
  }
  if (tooLong) problems.unshift(`o n8n manda até a S${i.n8n!.max} e o Mastra recusa acima da S${i.mastra!.max}`)
  for (const u of i.unread) problems.push(`não deu para ler: ${u}`)
  if (!i.n8nPassesWeek) details.push(`o ${REPO_NAMES.app} não repassa semana: $json.week_number para o Mastra (${CYCLE_FILES.n8nMicro})`)
  details.push(
    `fontes: ${REPO_NAMES.mastra}:${CYCLE_FILES.generator}#SEMANA_MAX e #clampSemana; ${REPO_NAMES.mastra}:${CYCLE_FILES.workflow}#semana; ${REPO_NAMES.app}:${CYCLE_FILES.n8nMacro}#total_weeks; ${REPO_NAMES.app}:${CYCLE_FILES.n8nMicro}#semana`,
  )
  details.push(...problems.map((p) => `problema: ${p}`))

  const ok = problems.length === 0
  let summary: string
  if (ok) summary = `semanas do ciclo batem: Mastra ${range(i.mastra)}, n8n ${range(i.n8n)}`
  else {
    const parts: string[] = []
    if (tooLong) parts.push(`o macrociclo do n8n tem de ${i.n8n!.min} a ${i.n8n!.max} semanas, o workflow do Mastra aceita no máximo ${i.mastra!.max}`)
    if (i.clampWraps === false && i.levels.some((l) => (l.rule ?? l.script) !== null)) parts.push(`acima do limite, a semana não volta para a S1${reach.length ? ` (${reach.join('; ')})` : ''}`)
    summary = parts.length ? `${cap(parts.join(' e, '))}.` : `${cap(problems[0])}.`
  }
  return { id: 'cycle-weeks', title: CYCLE_WEEKS_TITLE, ok, summary, details }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** `semana: z.number().int().min(1).max(6)` (ou `z.int()`) → { min, max }. */
export function zodWeekRange(src: string): Range | null {
  const m = /semana\s*:\s*z\s*\.\s*(?:number\(\)\s*\.\s*int\(\)|int\(\))((?:\s*\.\s*\w+\([^)]*\))*)/.exec(src)
  if (!m) return null
  const max = /\.\s*max\(\s*(\d+)\s*\)/.exec(m[1])
  const min = /\.\s*min\(\s*(\d+)\s*\)/.exec(m[1])
  return max ? { min: min ? Number(min[1]) : 1, max: Number(max[1]) } : null
}

/** `SEMANA_MAX = { iniciante: 6, ... }` → mapa nível → N. */
export function semanaMax(src: string): Record<string, number> | null {
  const init = constInit(src, 'SEMANA_MAX')
  if (!init) return null
  const out: Record<string, number> = {}
  for (const m of init.matchAll(/(\w+)\s*:\s*(\d+)/g)) out[m[1]] = Number(m[2])
  return Object.keys(out).length ? out : null
}

/** O `clampSemana` faz a semana voltar para a S1 (usa `%`)? `null` = função não achada. */
export function clampWraps(src: string): boolean | null {
  const f = fnBody(src, 'clampSemana')
  return f ? /%/.test(f.body) : null
}

/** Semanas do macrociclo no n8n: descrição do `total_weeks` ("entre 8 e 12"). */
export function n8nMacroRange(text: string): Range | null {
  const m = /total_weeks[\s\S]{0,400}?entre\s+(\d+)\s+e\s+(\d+)/.exec(text)
  return m ? { min: Number(m[1]), max: Number(m[2]) } : null
}

export async function cycleWeeksCheck(roots: Roots, reader: RulesReader): Promise<Check> {
  const [gen, wf, macro, micro] = await Promise.all([
    read(roots.mastra, CYCLE_FILES.generator),
    read(roots.mastra, CYCLE_FILES.workflow),
    read(roots.app, CYCLE_FILES.n8nMacro),
    read(roots.app, CYCLE_FILES.n8nMicro),
  ])
  const unread: string[] = []
  const max = gen ? semanaMax(gen) : null
  const wraps = gen ? clampWraps(gen) : null
  const mastra = wf ? zodWeekRange(wf) : null
  const n8n = macro ? n8nMacroRange(macro) : null
  if (!max) unread.push(`SEMANA_MAX em ${REPO_NAMES.mastra}:${CYCLE_FILES.generator}`)
  if (wraps === null) unread.push(`clampSemana em ${REPO_NAMES.mastra}:${CYCLE_FILES.generator}`)
  if (!mastra) unread.push(`semana do zod em ${REPO_NAMES.mastra}:${CYCLE_FILES.workflow}`)
  if (!n8n) unread.push(`semanas do macrociclo em ${REPO_NAMES.app}:${CYCLE_FILES.n8nMacro}`)

  const levels: CycleWeeksInput['levels'] = []
  for (const l of LEVELS) {
    const r = await reader.resolve(l.generator).catch(() => null)
    const w = r?.rules.constraints.weeks
    levels.push({
      label: l.label,
      rule: w?.kind === 'fixed' ? w.n : null,
      ruleOrigin: r?.origin ?? 'script',
      script: max?.[l.level] ?? null,
      weeks: (r?.rules.periodization ?? []).map((x) => {
        const p = r!.rules.phases.find((y) => y.id === x.phaseId)
        return { week: x.week, phase: p?.name ?? x.phaseId, deload: p?.deload ?? false }
      }),
    })
  }
  return cycleWeeks({ levels, clampWraps: wraps, mastra, n8n, n8nPassesWeek: !!micro && /semana\s*:\s*\$json\.week_number/.test(micro), unread })
}
