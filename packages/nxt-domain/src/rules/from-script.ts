// Regras de um gerador lidas do SCRIPT (é ele que gera o treino), em
// `nxtapp-vps/packages/<script>/src/`. Os módulos de dados são importados pelo worker
// `tsx` (sem parse de texto); funções puras do script (`chooseVariation`, `cyclePlan`,
// `weekPlan`) são chamadas com argumentos fixos para ler a estrutura que elas devolvem.
//
// Exceção única ao "sem parse de texto": tipos literais (`SessionsPerWeek = 2 | 3`) não
// existem em runtime, então saem do `types.ts` por regex — com a fonte registrada.
// Faltou dado: o campo fica ausente e o que faltou vai para `unparsed`.
import { runWorker, type ModuleCall, type ModulesExtract } from '../extract.js'
import type { Roots } from '../registry.js'
import { read } from '../source.js'
import { generator, type GeneratorSpec } from './generators.js'
import { cleanName, slug } from './markdown.js'
import type { PeriodCell, PeriodWeek, Phase, ProductRules, RuleExercise, RunningTemplate, Split, TierRule, Unparsed } from './types.js'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v))
const nums = (keys: string[]) => keys.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)

/** Remove chaves `undefined` (o objeto vira JSON igual ao que a fonte única terá). */
function compact<T extends Obj>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]
  return o
}

const srcDir = (g: GeneratorSpec) => `packages/${g.script}/src`

/** `export type <name> = 2 | 3;` → [2, 3]; `null` se não achar ou não for união numérica. */
export function numericUnion(src: string, name: string): number[] | null {
  const m = new RegExp(`export\\s+type\\s+${name}\\s*=\\s*([^;]+);`).exec(src)
  if (!m) return null
  const parts = m[1].split('|').map((p) => p.trim()).filter(Boolean)
  if (!parts.length || !parts.every((p) => /^\d+$/.test(p))) return null
  return parts.map(Number)
}

const lineOf = (src: string, re: RegExp) => {
  const m = re.exec(src)
  return m ? src.slice(0, m.index).split('\n').length : undefined
}

/** Contexto comum da normalização: exports por arquivo, fontes e `unparsed`. */
class Ctx {
  sources: string[] = []
  unparsed: Unparsed[] = []
  constructor(
    readonly g: GeneratorSpec,
    readonly m: ModulesExtract,
  ) {
    for (const e of m.errors) this.unparsed.push({ file: `mastra:${e.split(':')[0]}`, text: `não importou: ${e}` })
  }
  file = (rel: string) => `${srcDir(this.g)}/${rel}`
  /** Export `sym` de `rel`; registra a fonte quando existe. */
  get<T = unknown>(rel: string, sym: string): T | undefined {
    const v = this.m.exports[this.file(rel)]?.[sym]
    if (v !== undefined) this.src(rel, sym)
    return v as T | undefined
  }
  /** Como `get`, mas registra em `unparsed` quando falta. */
  need<T = unknown>(rel: string, sym: string, what: string): T | undefined {
    const v = this.get<T>(rel, sym)
    if (v === undefined) this.miss(rel, `${sym} ausente: ${what} não extraído`)
    return v
  }
  call(fn: string, args?: unknown[]) {
    return this.m.calls.find((c) => c.fn === fn && (!args || JSON.stringify(c.args) === JSON.stringify(args)))
  }
  src(rel: string, sym: string) {
    const s = `mastra:${this.file(rel)}#${sym}`
    if (!this.sources.includes(s)) this.sources.push(s)
  }
  miss(rel: string, text: string, line?: number) {
    this.unparsed.push(compact({ file: `mastra:${this.file(rel)}`, line, text }))
  }
  base(): ProductRules {
    return {
      generatorId: this.g.id,
      product: this.g.product,
      kind: this.g.kind,
      origin: 'script',
      sources: this.sources,
      tiers: [],
      exercises: [],
      splits: [],
      phases: [],
      periodization: [],
      constraints: {},
      unparsed: this.unparsed,
    }
  }
}

// ---------------------------------------------------------------------------
// Musculação (iniciante / intermediário / avançado, base e -lesao)
// ---------------------------------------------------------------------------

const LIFT_FILES = ['data/tier-list.ts', 'data/periodization.ts', 'data/params.ts', 'data/splits.ts']
const FREQS = [1, 2, 3, 4, 5, 6, 7]
/** `chooseVariation(freq, tempo, semana)`: tempo/semana só mudam o arquétipo, não os dias. */
const liftCalls = (g: GeneratorSpec): ModuleCall[] => FREQS.map((f) => ({ file: `${srcDir(g)}/data/splits.ts`, fn: 'chooseVariation', args: [f, 60, 1] }))

/** Símbolos que o `lesao.ts` declara mas não exporta (logo, não dá para importar). */
const LESAO_PRIVATE = ['WARN', 'ADAPT_TEXT', 'REHAB_GROUPS']

export function liftFromModules(g: GeneratorSpec, m: ModulesExtract, lesaoSrc: string | null = null): ProductRules {
  const c = new Ctx(g, m)
  const r = c.base()

  // Lista curada
  const catalog = c.need<Obj[]>('data/tier-list.ts', 'CATALOG', 'lista curada')
  if (Array.isArray(catalog)) {
    r.exercises = catalog.map((e) => {
      const name = cleanName(String(e.nome ?? ''))
      return compact<RuleExercise>({
        id: slug(name),
        name,
        tier: String(e.tier ?? ''),
        type: str(e.tipo),
        group: str(e.grupo),
        factor: typeof e.fator === 'number' ? e.fator : undefined,
        complexity: str(e.complexidade),
      })
    })
    r.exercises.forEach((e, i) => {
      if (!e.name || !e.tier) c.miss('data/tier-list.ts', `CATALOG[${i}] sem nome ou tier: ${JSON.stringify(catalog[i])}`)
    })
    r.exercises = r.exercises.filter((e) => e.name && e.tier)
  }

  // Tiers: descanso do STRAIGHT por tier (+ ISO quando o catálogo tem tier ISO)
  const rest = c.need<Record<string, number>>('data/params.ts', 'REST_STRAIGHT', 'descanso por tier')
  if (isObj(rest)) r.tiers = Object.entries(rest).map(([tier, s]) => ({ tier, rest: `${s}s` }) as TierRule)
  if (r.exercises.some((e) => e.tier === 'ISO')) {
    const iso = c.get<number>('data/params.ts', 'REST_ISO')
    r.tiers.push(compact<TierRule>({ tier: 'ISO', rest: iso === undefined ? undefined : `${iso}s` }))
  }

  // Fases e periodização
  const phaseName = c.need<Record<string, string>>('data/periodization.ts', 'PHASE_NAME', 'fases e semanas')
  if (isObj(phaseName)) {
    const weeks = nums(Object.keys(phaseName))
    const tables = {
      sets: c.get<Record<string, Obj>>('data/periodization.ts', 'SERIES_BY_WEEK') ?? c.get<Record<string, Obj>>('data/periodization.ts', 'SERIES_BASE'),
      reps: c.get<Record<string, Obj>>('data/periodization.ts', 'REPS_BY_WEEK'),
      rirTier: c.get<Record<string, Obj>>('data/periodization.ts', 'RIR_LABEL') ?? c.get<Record<string, Obj>>('data/periodization.ts', 'RIR_NUM'),
    }
    const rirWeek = tables.rirTier ? undefined : c.get<Record<string, number>>('data/periodization.ts', 'RIR_BY_WEEK')
    if (!tables.sets) c.miss('data/periodization.ts', 'SERIES_BY_WEEK/SERIES_BASE ausentes: séries por semana não extraídas')
    if (!tables.rirTier && !rirWeek) c.miss('data/periodization.ts', 'RIR_BY_WEEK/RIR_LABEL/RIR_NUM ausentes: RIR por semana não extraído')
    for (const w of weeks) {
      const name = cleanName(String(phaseName[w]))
      const id = slug(name)
      if (!r.phases.some((p) => p.id === id)) r.phases.push({ id, name, deload: /deload/i.test(name) })
      const tiers = new Set<string>()
      for (const t of Object.values(tables)) if (isObj(t?.[w])) Object.keys(t[w] as Obj).forEach((k) => tiers.add(k))
      const byTier: Record<string, PeriodCell> = {}
      for (const t of tiers) {
        byTier[t] = compact<PeriodCell>({
          sets: str((tables.sets?.[w] as Obj | undefined)?.[t]),
          reps: str((tables.reps?.[w] as Obj | undefined)?.[t]),
          rir: str((tables.rirTier?.[w] as Obj | undefined)?.[t] ?? rirWeek?.[w]),
        })
      }
      r.periodization.push({ week: w, phaseId: id, byTier })
    }
    if (weeks.length) r.constraints.weeks = { kind: 'fixed', n: weeks.length }
  }

  // Splits: a variação canônica de cada frequência (dias = esqueleto de slots)
  const skeleton = c.get<Record<string, Obj[]>>('data/splits.ts', 'DAY_SKELETON')
  for (const f of FREQS) {
    const v = c.call('chooseVariation', [f, 60, 1])?.result
    if (!isObj(v) || !Array.isArray(v.days) || !v.days.length) continue
    c.src('data/splits.ts', 'chooseVariation')
    r.splits.push(
      compact<Split>({
        id: `${f}x`,
        freq: f,
        name: String(v.nome ?? ''),
        days: (v.days as Obj[]).map((d) => {
          const slots = skeleton?.[String(d.dayType)]
          return compact({
            label: String(d.subName ?? d.dayType ?? ''),
            exercises: [],
            slots: Array.isArray(slots) ? slots.map((s) => ({ group: String(s.grupo), tier: String(s.tier) })) : undefined,
          })
        }),
      }),
    )
  }
  if (!r.splits.length) {
    const errs = m.calls.filter((x) => x.fn === 'chooseVariation' && x.error).map((x) => x.error)
    c.miss('data/splits.ts', `nenhuma variação extraída por chooseVariation${errs.length ? `: ${errs[0]}` : ''}`)
  } else r.constraints.daysPerWeek = r.splits.map((s) => s.freq)

  const byTempo = c.get<Obj>('data/params.ts', 'N_EXERCISES_BY_TEMPO')
  if (isObj(byTempo)) r.constraints.durations = nums(Object.keys(byTempo))

  // Lesão: 🚫 por região (BLOCKED). ⚠ e reabilitadores são privados do módulo.
  if (g.kind === 'lesao') {
    const blocked = c.need<Record<string, string[]>>('data/lesao.ts', 'BLOCKED', 'exercícios bloqueados por região')
    if (isObj(blocked)) {
      for (const [region, names] of Object.entries(blocked)) {
        for (const raw of names) {
          const name = cleanName(raw)
          const ex = r.exercises.find((e) => e.name === name)
          if (!ex) {
            c.miss('data/lesao.ts', `BLOCKED.${region}: "${name}" não está no CATALOG`)
            continue
          }
          ex.injury = { ...ex.injury, [region]: { status: 'bloqueado' } }
        }
      }
    }
    if (lesaoSrc) {
      for (const sym of LESAO_PRIVATE) {
        const re = new RegExp(`^const\\s+${sym}\\b`, 'm')
        if (re.test(lesaoSrc)) c.miss('data/lesao.ts', `${sym} não é exportado: não dá para importar (⚠ adaptar/reabilitadores do script não extraídos)`, lineOf(lesaoSrc, re))
      }
    }
  }
  return r
}

// ---------------------------------------------------------------------------
// Força para Corredores
// ---------------------------------------------------------------------------

const SR_FILES = ['data/phases.ts', 'data/pool.ts', 'data/rules.ts', 'macro.ts']
/** Prova a 8 semanas do início: só para saber se o ciclo é medido pela data da prova. */
const RACE_PROBE = { race_date: '2026-03-01', cycle_start_date: '2026-01-04' }
const srCalls = (g: GeneratorSpec): ModuleCall[] => [
  { file: `${srcDir(g)}/macro.ts`, fn: 'cyclePlan', args: [{}] },
  { file: `${srcDir(g)}/macro.ts`, fn: 'weeksUntilRace', args: [RACE_PROBE] },
]

export function strengthRunnersFromModules(g: GeneratorSpec, m: ModulesExtract, typesSrc: string | null): ProductRules {
  const c = new Ctx(g, m)
  const r = c.base()

  const tierRoles = c.get<Record<string, Obj>>('data/rules.ts', 'TIER_ROLES')
  if (isObj(tierRoles)) r.tiers = Object.entries(tierRoles).map(([tier, v]) => compact<TierRule>({ tier, label: str(v.role), role: str(v.description) }))

  const pool = c.need<Obj[]>('data/pool.ts', 'POOL', 'lista curada')
  if (Array.isArray(pool)) {
    r.exercises = pool.map((e) => {
      const name = cleanName(String(e.name_pt ?? e.name_en ?? ''))
      return compact<RuleExercise>({ id: slug(name), name, tier: String(e.tier ?? ''), type: str(e.category), group: str(e.slot), equipment: str(e.equip) })
    })
    r.exercises.forEach((e, i) => {
      if (!e.name || !e.tier) c.miss('data/pool.ts', `POOL[${i}] sem nome ou tier: ${String(pool[i].id)}`)
    })
    r.exercises = r.exercises.filter((e) => e.name && e.tier)
  }

  const phases = c.need<string[]>('data/phases.ts', 'PHASES', 'fases')
  const params = c.get<Record<string, Obj>>('data/phases.ts', 'PHASE_PARAMS')
  if (Array.isArray(phases)) r.phases = phases.map((p) => compact<Phase>({ id: slug(p), name: p, deload: /deload/i.test(p), params: params?.[p] }))

  const dist = c.need<Record<string, Record<string, number>>>('data/phases.ts', 'PHASE_DISTRIBUTION_BY_CYCLE', 'distribuição de fases por ciclo')
  if (isObj(dist))
    r.phaseDistribution = Object.fromEntries(Object.entries(dist).map(([n, d]) => [n, Object.fromEntries(Object.entries(d).map(([p, k]) => [slug(p), k]))]))

  // Periodização do ciclo padrão (sem prova nem override), pelo `cyclePlan` do script.
  const plan = c.call('cyclePlan')?.result
  const und = c.get<Obj[]>('data/phases.ts', 'WEEK_UNDULATION')
  if (isObj(plan) && Array.isArray(plan.phase_by_week)) {
    c.src('macro.ts', 'cyclePlan')
    const seen: Record<string, number> = {}
    r.periodization = (plan.phase_by_week as string[]).map((p, i) => {
      seen[p] = (seen[p] ?? 0) + 1
      const u = und?.find((x) => x.phase === p && x.week_in_phase === seen[p])
      return compact<PeriodWeek>({ week: i + 1, phaseId: slug(p), volume: str(u?.volume), byTier: {} })
    })
  } else c.miss('macro.ts', `cyclePlan não devolveu o plano: ${c.call('cyclePlan')?.error ?? 'sem phase_by_week'}`)

  const min = c.get<number>('data/phases.ts', 'MIN_CYCLE_WEEKS')
  const max = c.get<number>('data/phases.ts', 'MAX_CYCLE_WEEKS')
  const def = c.get<number>('macro.ts', 'DEFAULT_CYCLE_WEEKS')
  const race = c.call('weeksUntilRace')
  if (typeof min === 'number' && typeof max === 'number' && typeof def === 'number' && race && !race.error) {
    c.src('macro.ts', 'weeksUntilRace')
    r.constraints.weeks = { kind: 'range', min, max, default: def, byRaceDate: typeof race.result === 'number' }
  } else c.miss('macro.ts', 'MIN_CYCLE_WEEKS/MAX_CYCLE_WEEKS/DEFAULT_CYCLE_WEEKS/weeksUntilRace incompletos: semanas do ciclo não extraídas')

  const tf = 'types.ts'
  const days = typesSrc ? numericUnion(typesSrc, 'SessionsPerWeek') : null
  const durs = typesSrc ? numericUnion(typesSrc, 'SessionDuration') : null
  if (days) {
    r.constraints.daysPerWeek = days
    c.src(tf, 'SessionsPerWeek')
  } else c.miss(tf, 'SessionsPerWeek não encontrado como união numérica: dias por semana não extraídos')
  if (durs) {
    r.constraints.durations = durs
    c.src(tf, 'SessionDuration')
  } else c.miss(tf, 'SessionDuration não encontrado como união numérica: durações não extraídas')
  return r
}

// ---------------------------------------------------------------------------
// Corrida
// ---------------------------------------------------------------------------

const RUN_FILES = ['data/methods.ts', 'data/templates.ts', 'data/periodization.ts']
const runCalls = (g: GeneratorSpec): ModuleCall[] => [{ file: `${srcDir(g)}/data/periodization.ts`, fn: 'weekPlan', args: ['prova', 1, 10] }]

export function runningFromModules(g: GeneratorSpec, m: ModulesExtract): ProductRules {
  const c = new Ctx(g, m)
  const r = c.base()

  const phaseDb = c.need<Record<string, string>>('data/periodization.ts', 'PHASE_DB', 'fases')
  if (isObj(phaseDb)) r.phases = Object.keys(phaseDb).map((f) => ({ id: slug(f), name: f, deload: /deload/i.test(f) }))

  const wp = c.call('weekPlan')
  if (wp && !wp.error && isObj(wp.result)) {
    c.src('data/periodization.ts', 'weekPlan')
    r.constraints.weeks = { kind: 'race' }
  } else c.miss('data/periodization.ts', `weekPlan(modo, semana, semanasAteProva) indisponível: ${wp?.error ?? 'sem resultado'}`)

  const methods = c.need<Record<string, Obj>>('data/methods.ts', 'METHODS', 'métodos')
  const templates = c.need<Record<string, Record<string, Obj>>>('data/templates.ts', 'TEMPLATES', 'templates')
  const tpl: RunningTemplate[] = []
  if (isObj(templates))
    for (const [limitante, byObj] of Object.entries(templates))
      for (const [objetivo, p] of Object.entries(byObj))
        tpl.push(
          compact<RunningTemplate>({
            limitante,
            objetivo,
            p1: str(p.p1),
            p2: str(p.p2),
            p3: str(p.p3),
            grids: isObj(p.grids) ? (p.grids as Record<string, string[]>) : {},
            kmRange: isObj(p.kmRange) ? (p.kmRange as Record<string, string>) : undefined,
          }),
        )
  r.running = {
    methods: isObj(methods) ? Object.entries(methods).map(([name, v]) => ({ ...v, name: String(v.name ?? name) })) : [],
    templates: tpl,
  }
  return r
}

// ---------------------------------------------------------------------------

/** Regras do gerador lidas do script dele (`roots.mastra`). */
export async function rulesFromScript(roots: Roots, generatorId: string): Promise<ProductRules> {
  const g = generator(generatorId)
  const dir = srcDir(g)
  const job = (files: string[], calls: ModuleCall[]) =>
    runWorker<ModulesExtract>({ kind: 'modules', root: roots.mastra, files: files.map((f) => `${dir}/${f}`), calls })
  if (g.product === 'strength-runners') {
    const [m, types] = await Promise.all([job(SR_FILES, srCalls(g)), read(roots.mastra, `${dir}/types.ts`)])
    return strengthRunnersFromModules(g, m, types)
  }
  if (g.product === 'running') return runningFromModules(g, await job(RUN_FILES, runCalls(g)))
  const files = g.kind === 'lesao' ? [...LIFT_FILES, 'data/lesao.ts'] : LIFT_FILES
  const [m, lesao] = await Promise.all([job(files, liftCalls(g)), g.kind === 'lesao' ? read(roots.mastra, `${dir}/data/lesao.ts`) : null])
  return liftFromModules(g, m, lesao)
}
