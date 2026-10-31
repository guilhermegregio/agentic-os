// Ciclo pela regra do gerador: qual gerador vale para o alvo e as respostas, quantas
// semanas o ciclo tem (fixo na musculação, pela anamnese em Força p/ Corredores, pela
// data da prova ou ciclo do modo contínuo na Corrida) e a fase de cada semana como o
// produto a define. Nada é ajustado em silêncio: semana, dias ou duração fora da regra
// viram 400 com o motivo.
//
// As regras vêm do `@agentic-os/nxt-domain` (`rulesFromScript`, na raiz da versão: main
// ou worktree); o que depende das respostas (nível × lesão, dias pedidos, semanas até a
// prova) sai do código do próprio script, pelo worker (`planWithScript`).
import { GENERATORS, rulesFromScript, type ProductId, type ProductRules, type Roots } from '@agentic-os/nxt-domain'
import type { PlanJob, ScriptPlan } from './runners/script-worker.js'
import { LabError, type CyclePlan, type CycleWeekPlan, type RunInput, type TargetOption } from './types.js'

export type RulesOf = (roots: Roots, generatorId: string) => Promise<ProductRules>
export type PlanOf = (job: Omit<PlanJob, 'op'>) => Promise<ScriptPlan>

/** Mesmo slug do nxt-domain (ids de fase das regras). */
export const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const FAMILY: Record<ProductId, PlanJob['family']> = { 'weight-training': 'lift', 'strength-runners': 'strength-runners', running: 'running' }
const BY_PRODUCT: Partial<Record<ProductId, string>> = { 'strength-runners': 'nxt-strength-runners', running: 'nxt-run' }

/** Gerador fixo do alvo: script pelo pacote; Mastra só fora da musculação (lá sai do nível × lesão). */
export function generatorOfTarget(t: Pick<TargetOption, 'kind' | 'id' | 'product'>): string | undefined {
  if (t.kind === 'script') return GENERATORS.find((g) => g.script === t.id)?.id
  return BY_PRODUCT[t.product]
}

/** "do intermediário", "do iniciante com lesão", "de Força para Corredores", "da Corrida". */
export function cycleOwner(generatorId: string): string {
  const m = /^nxt-lift-(iniciante|intermediario|avancado)(-lesao)?$/.exec(generatorId)
  if (m) return `do ${{ iniciante: 'iniciante', intermediario: 'intermediário', avancado: 'avançado' }[m[1]]}${m[2] ? ' com lesão' : ''}`
  if (generatorId === 'nxt-strength-runners') return 'de Força para Corredores'
  if (generatorId === 'nxt-run') return 'da Corrida'
  return `de ${generatorId}`
}

const list = (ns: number[]) => (ns.length > 1 ? `${ns.slice(0, -1).join(', ')} ou ${ns.at(-1)}` : String(ns[0]))

/** Regras por (raiz, gerador), reaproveitadas por `ttlMs` (cada leitura é um subprocesso). */
export function cachedRules(base: RulesOf = rulesFromScript, ttlMs = 5 * 60_000): RulesOf {
  const hits = new Map<string, { at: number; p: Promise<ProductRules> }>()
  return (roots, id) => {
    const key = `${roots.mastra}|${id}`
    const hit = hits.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.p
    const p = base(roots, id)
    hits.set(key, { at: Date.now(), p })
    p.catch(() => hits.delete(key))
    return p
  }
}

/** `weeks` do alvo no catálogo. */
export function weeksOption(r: ProductRules): TargetOption['weeks'] {
  const w = r.constraints.weeks
  if (!w) return undefined
  if (w.kind === 'fixed') return w.n
  if (w.kind === 'race') return 'race'
  return { min: w.min, max: w.max, default: w.default }
}

export function constraintsOption(r: ProductRules): TargetOption['constraints'] {
  const { daysPerWeek, durations } = r.constraints
  if (!daysPerWeek && !durations) return undefined
  return { ...(daysPerWeek ? { daysPerWeek } : {}), ...(durations ? { durations } : {}) }
}

function weekOf(r: ProductRules, semana: number, rawPhase: string): CycleWeekPlan {
  const id = slug(rawPhase)
  const p = r.phases.find((x) => x.id === id || slug(x.name) === id)
  if (!p) throw new LabError(`a fase "${rawPhase}" da S${semana} não está nas fases de ${r.generatorId} (${r.phases.map((x) => x.name).join(', ')})`, 422)
  return { semana, phaseId: p.id, fase: p.name, deload: p.deload }
}

export type ResolvedCycle = { plan: CyclePlan; rules: ProductRules; limits: { weeks: number; durations?: number[] } }

/**
 * Gerador, regras e plano do ciclo para o alvo + respostas, já checando dias e duração.
 * Erro de regra é 400 com o motivo; regra que não declara as semanas é 422.
 */
export async function resolveCycle(a: { target: TargetOption; roots: Roots; input: Pick<RunInput, 'product' | 'anamnese' | 'today'>; rulesOf: RulesOf; planOf: PlanOf }): Promise<ResolvedCycle> {
  const { target, roots, input } = a
  const fixed = generatorOfTarget(target)
  const pkg = target.kind === 'script' ? target.id : fixed ? GENERATORS.find((g) => g.id === fixed)?.script : undefined
  let sp: ScriptPlan
  try {
    sp = await a.planOf({ mastraRoot: roots.mastra, ...(pkg ? { pkg } : {}), family: FAMILY[input.product], anamnese: input.anamnese, ...(input.today ? { today: input.today } : {}) })
  } catch (e) {
    throw new LabError(e instanceof Error ? e.message.replace(/^plano [\w-]+: /, '') : String(e), 400)
  }
  const generatorId = fixed ?? (sp.level ? `nxt-lift-${sp.level}` : undefined)
  if (!generatorId || !GENERATORS.some((g) => g.id === generatorId)) throw new LabError(`não há gerador para ${target.id} com estas respostas (nível: ${sp.level ?? '—'})`, 400)
  const rules = await a.rulesOf(roots, generatorId)
  const owner = cycleOwner(generatorId)
  const label = GENERATORS.find((g) => g.id === generatorId)!.label

  const { daysPerWeek, durations, weeks } = rules.constraints
  if (daysPerWeek?.length && sp.freq != null && !daysPerWeek.includes(sp.freq)) throw new LabError(`${label} aceita ${list(daysPerWeek)} dias por semana (pedido: ${sp.freq})`, 400)
  if (durations?.length && sp.tempo != null && !durations.includes(sp.tempo)) throw new LabError(`${label} aceita sessões de ${list(durations)} min (pedido: ${sp.tempo})`, 400)
  if (!weeks) throw new LabError(`a regra de ${generatorId} não declara as semanas do ciclo (${rules.unparsed.map((u) => u.text).join('; ') || 'sem detalhe'})`, 422)

  let plan: CycleWeekPlan[]
  let basis: string
  if (weeks.kind === 'fixed') {
    plan = Array.from({ length: weeks.n }, (_, i) => {
      const pw = rules.periodization.find((w) => w.week === i + 1)
      if (!pw) throw new LabError(`a periodização de ${generatorId} não tem a S${i + 1}`, 422)
      const p = rules.phases.find((x) => x.id === pw.phaseId)
      return { semana: i + 1, phaseId: pw.phaseId, fase: p?.name ?? pw.phaseId, deload: !!p?.deload }
    })
    basis = 'ciclo fixo do gerador'
  } else {
    if (weeks.kind === 'range' && sp.requestedWeeks != null && (sp.requestedWeeks < weeks.min || sp.requestedWeeks > weeks.max))
      throw new LabError(`o ciclo ${owner} tem de ${weeks.min} a ${weeks.max} semanas (pedido: ${sp.requestedWeeks})`, 400)
    if (sp.missingRaceDate) throw new LabError('modo prova precisa da data da prova (dataProva ou raceDate) para o gerador contar as semanas', 400)
    if (!sp.weeks || !sp.phases?.length) throw new LabError(`o script de ${generatorId} não devolveu as semanas do ciclo`, 422)
    plan = sp.phases.slice(0, sp.weeks).map((f, i) => weekOf(rules, i + 1, f))
    basis = sp.basis ?? 'script'
  }
  return { plan: { generatorId, n: plan.length, weeks: plan, basis }, rules, limits: { weeks: plan.length, ...(durations ? { durations } : {}) } }
}

/** Semana fora de 1..N: recusada com o tamanho do ciclo. */
export function checkSemana(plan: CyclePlan, semana: number): void {
  if (!Number.isInteger(semana) || semana < 1 || semana > plan.n)
    throw new LabError(`o ciclo ${cycleOwner(plan.generatorId)} tem ${plan.n} semanas (pedido: S${semana}${plan.basis === 'ciclo fixo do gerador' ? '' : `; ${plan.basis}`})`, 400)
}
