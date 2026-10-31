// Worker do runner de script: roda via `tsx` num subprocesso com cwd no pacote do
// gerador (`<nxtapp-vps>/packages/<pkg>`, da main ou do worktree), importa o código do
// próprio repo — `src/{generate,render}.ts` do pacote, os mappers da anamnese e o
// `treino-parser` do Mastra — e devolve `{ markdown, json, seed, warnings }` em JSON no
// stdout. Sem LLM e sem rede: mesma entrada + mesma seed → mesmo treino.
//
// Entrada: um `ScriptJob` (gerar) ou `PlanJob` (`op: 'plan'`: o que o gerador calcula
// para as respostas — nível, dias, duração, semanas do ciclo e fase de cada uma) em JSON
// no stdin. Nada é ajustado em silêncio: valor fora do que a regra aceita é erro.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export type ScriptJob = {
  mastraRoot: string
  pkg: string
  family: 'lift' | 'strength-runners' | 'running'
  input: {
    anamnese: Record<string, unknown>
    semana: number
    seed: number
    userId?: string
    includeWarmup: boolean
    includeMobility: boolean
    mobilityMinutes: 5 | 10 | 15
  }
  /** Data de referência (AAAA-MM-DD) da S1 para "semanas até a prova"; default hoje. */
  today?: string
  /** Limites da regra do gerador (o Lab já recusou antes; aqui é a última barreira). */
  limits?: { weeks?: number; durations?: number[] }
}

export type ScriptOutput = { markdown: string; json: unknown; seed: number; warnings: string[] }

export type PlanJob = {
  op: 'plan'
  mastraRoot: string
  /** Pacote do script (corrida e força p/ corredores leem o ciclo dele). */
  pkg?: string
  family: 'lift' | 'strength-runners' | 'running'
  anamnese: Record<string, unknown>
  today?: string
}

/** O que o gerador calcula para as respostas. Ausente = o gerador não decide aquilo. */
export type ScriptPlan = {
  /** Musculação: nível × lesão da anamnese (`mapAnamnese`), ex.: `intermediario-lesao`. */
  level?: string
  /** Dias por semana e minutos por sessão pedidos (antes de qualquer limite do mapper). */
  freq?: number
  tempo?: number
  /** Força p/ Corredores e Corrida: semanas do ciclo e a fase de cada uma, pelo script. */
  weeks?: number
  phases?: string[]
  /** De onde saiu o nº de semanas (data da prova, duração do plano, padrão, modo contínuo). */
  basis?: string
  /** Força p/ Corredores: `planDuration` pedido (o mapper limita a 4..12 em silêncio). */
  requestedWeeks?: number
  /** Corrida: modo prova sem data. */
  missingRaceDate?: boolean
}
const LIB = 'apps/nxt-agents/src/lib'
type Mod = Record<string, any>
const load = (root: string, rel: string) => import(pathToFileURL(join(root, rel)).href) as Promise<Mod>

const warnings: string[] = []

const BOOL: Record<string, boolean> = { true: true, yes: true, false: false, no: false }

/** Respostas do app chegam como string ("4", "yes"); os schemas do Mastra esperam número/boolean. */
export function coerceNumbers(a: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(a)) {
    const t = typeof v === 'string' ? v.trim() : null
    out[k] = t == null ? v : /^\d+$/.test(t) ? Number(t) : t in BOOL ? BOOL[t] : v
  }
  return out
}

function zodFail(where: string, err: { issues?: { path: (string | number)[]; message: string }[] }): never {
  const issues = (err.issues ?? []).map((i) => `${i.path.join('.') || '<raiz>'}: ${i.message}`).join('; ')
  throw new Error(`anamnese inválida para ${where}: ${issues}`)
}

// --- musculação: espelha `scriptPort.generateBase` de lib/microcycle-generator.ts ---------

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
const DAY_TO_NUM: Record<string, number> = { domingo: 0, dom: 0, segunda: 1, seg: 1, terca: 2, ter: 2, quarta: 3, qua: 3, quinta: 4, qui: 4, sexta: 5, sex: 5, sabado: 6, sab: 6 }
const JOINT_TO_REGIAO: Record<string, string> = { joelho: 'joelho', tornozelo: 'joelho', ombro: 'ombro', quadril: 'quadril', lombar: 'lombar', coluna: 'lombar', 'lombar/coluna': 'lombar', cotovelo: 'cotovelo' }
const PKG_LEVEL: Record<string, string> = { beginer: 'iniciante', intermediate: 'intermediario', advanced: 'avancado' }

/** Nível do pacote escolhido (o alvo manda, não a anamnese): `nxt-lift-advanced-lesao-script` → avancado, lesão. */
export function liftPackageLevel(pkg: string): { base: string; lesao: boolean } {
  const m = /^nxt-lift-(\w+?)(-lesao)?-script$/.exec(pkg)
  if (!m || !PKG_LEVEL[m[1]]) throw new Error(`pacote de musculação desconhecido: ${pkg}`)
  return { base: PKG_LEVEL[m[1]], lesao: !!m[2] }
}

export function liftScriptInputs(
  mapped: { freq: number; tempo: number; days: string[]; joints: string[] },
  pkg: string,
  semana: number,
  seed: number,
  warn: string[] = [],
  limits: ScriptJob['limits'] = {},
): { freq: number; tempo: number; semana: number; seed: number; dias?: number[]; lesoes?: string[] } {
  const { base, lesao } = liftPackageLevel(pkg)
  // a regra do gerador manda: fora dela é erro, nunca ajuste silencioso
  if (limits.durations?.length && !limits.durations.includes(mapped.tempo))
    throw new Error(`o ${base} aceita sessões de ${limits.durations.join(', ')} min (pedido: ${mapped.tempo})`)
  if (limits.weeks != null && (semana < 1 || semana > limits.weeks)) throw new Error(`o ciclo do ${base} tem ${limits.weeks} semanas (pedido: S${semana})`)
  const tempo = mapped.tempo
  const sem = semana
  const dias = mapped.days.map((d) => DAY_TO_NUM[norm(d)]).filter((n): n is number => n !== undefined)
  // a anamnese sem lesão ativa não traz articulações; o pacote "-lesao" escolhido à mão recebe nenhuma
  const lesoes = [...new Set(mapped.joints.map((j) => JOINT_TO_REGIAO[norm(j)]).filter((r): r is string => !!r))]
  if (lesao && !lesoes.length) warn.push('pacote com lesão sem articulação ativa na anamnese (injury ≠ active)')
  return { freq: mapped.freq, tempo, semana: sem, seed, ...(dias.length ? { dias } : {}), ...(lesao && lesoes.length ? { lesoes } : {}) }
}

async function lift(job: ScriptJob): Promise<ScriptOutput> {
  const { mastraRoot: root, pkg, input } = job
  const pkgDir = `packages/${pkg}`
  const [mapper, gen, ren, parser] = await Promise.all([
    load(root, `${LIB}/anamnese-mapper.ts`),
    load(root, `${pkgDir}/src/generate.ts`),
    load(root, `${pkgDir}/src/render.ts`),
    load(root, `${LIB}/treino-parser.ts`),
  ])
  const parsed = mapper.AnamneseSchema.safeParse(coerceNumbers(input.anamnese))
  if (!parsed.success) zodFail('musculação (AnamneseSchema)', parsed.error)
  const mapped = mapper.mapAnamnese(parsed.data, input.semana, {})
  const { base } = liftPackageLevel(pkg)
  let markdown: string = ren.render(gen.generate(liftScriptInputs(mapped, pkg, input.semana, input.seed, warnings, job.limits)))
  if (input.includeWarmup) {
    const warm = await load(root, 'packages/nxt-lift-warmup-script/src/render.ts')
    markdown = warm.render(markdown, base)
  }
  if (input.includeMobility) {
    const mob = await load(root, 'packages/nxt-lift-mobility-script/src/render.ts')
    markdown = mob.render(markdown, input.mobilityMinutes)
  }
  return { markdown, json: parser.parseTreino(markdown), seed: input.seed, warnings }
}

// --- força para corredores ------------------------------------------------------------

async function strengthRunners(job: ScriptJob): Promise<ScriptOutput> {
  const { mastraRoot: root, pkg, input } = job
  const [mapper, gen, ren] = await Promise.all([
    load(root, `${LIB}/strength-runners-mapper.ts`),
    load(root, `packages/${pkg}/src/generate.ts`),
    load(root, `packages/${pkg}/src/render.ts`),
  ])
  const parsed = mapper.StrengthRunnersAnamneseSchema.safeParse(coerceNumbers(input.anamnese))
  if (!parsed.success) zodFail('força para corredores (StrengthRunnersAnamneseSchema)', parsed.error)
  const anamnese = mapper.mapStrengthRunnersAnamnese(parsed.data, { userId: input.userId })
  const microcycle = gen.generate({ anamnese, week: input.semana, seed: input.seed })
  // `parsed_data` (toParsedData) só existe dentro do workflow; aqui vai o microciclo do motor
  return { markdown: ren.render(microcycle), json: microcycle, seed: input.seed, warnings }
}

// --- corrida ----------------------------------------------------------------------------

/** Semanas inteiras de `today` até a data da prova (1..52). */
export function weeksUntil(date: string, today: string): number | undefined {
  const d = Date.parse(date)
  const t = Date.parse(today)
  if (Number.isNaN(d) || Number.isNaN(t)) return undefined
  return Math.min(52, Math.max(1, Math.ceil((d - t) / (7 * 86_400_000))))
}

/** Semanas até a prova na semana `semana` do ciclo (a S1 começa em `today`). */
export function weeksLeft(date: string, today: string, semana: number): number | undefined {
  const total = weeksUntil(date, today)
  return total == null ? undefined : Math.max(1, total - (semana - 1))
}

async function running(job: ScriptJob): Promise<ScriptOutput> {
  const { mastraRoot: root, pkg, input } = job
  const [gen, ren] = await Promise.all([load(root, `packages/${pkg}/src/generate.ts`), load(root, `packages/${pkg}/src/render.ts`)])
  const a = coerceNumbers(input.anamnese)
  const today = job.today ?? new Date().toISOString().slice(0, 10)
  const semanasAteProva = a.modo === 'prova' && typeof a.dataProva === 'string' ? weeksLeft(a.dataProva, today, input.semana) : undefined
  // mesmo recorte do step gerar-treino-running-script (RunningAnamneseSchema)
  const microcycle = gen.generate({
    objetivo: a.objetivo,
    limitante: a.limitante,
    modo: a.modo,
    frequencia: a.frequencia,
    tempoSessao: a.tempoSessao,
    semana: input.semana,
    ...(semanasAteProva ? { semanasAteProva } : {}),
    recuperacao: a.recuperacao ?? 'normal',
    lesao: a.lesao === true || a.lesao === 'true',
    seed: input.seed,
  })
  return { markdown: ren.render(microcycle), json: microcycle, seed: input.seed, warnings }
}

const FAMILIES = { lift, 'strength-runners': strengthRunners, running }

// --- plano: o que o gerador calcula para as respostas -------------------------------------

/** Período do Modo Contínuo: menor p em que as fases de S1…Sp se repetem em Sp+1…S2p. */
export function continuousPeriod(faseOf: (s: number) => string, max = 26): number | null {
  for (let p = 2; p <= max; p++) {
    let same = true
    for (let s = 1; s <= p && same; s++) same = faseOf(s) === faseOf(s + p)
    if (same) return p
  }
  return null
}

async function plan(job: PlanJob): Promise<ScriptPlan> {
  const root = job.mastraRoot
  const today = job.today ?? new Date().toISOString().slice(0, 10)
  if (job.family === 'lift') {
    const mapper = await load(root, `${LIB}/anamnese-mapper.ts`)
    const parsed = mapper.AnamneseSchema.safeParse(coerceNumbers(job.anamnese))
    if (!parsed.success) zodFail('musculação (AnamneseSchema)', parsed.error)
    const m = mapper.mapAnamnese(parsed.data, 1, {})
    return { level: m.nivel, freq: m.freq, tempo: m.tempo }
  }
  if (job.family === 'strength-runners') {
    const pkg = job.pkg ?? 'nxt-strength-runners-script'
    const [mapper, macro] = await Promise.all([load(root, `${LIB}/strength-runners-mapper.ts`), load(root, `packages/${pkg}/src/macro.ts`)])
    const parsed = mapper.StrengthRunnersAnamneseSchema.safeParse(coerceNumbers(job.anamnese))
    if (!parsed.success) zodFail('força para corredores (StrengthRunnersAnamneseSchema)', parsed.error)
    const a = parsed.data as { availableDays: string[]; weeklyDays?: number; planDuration?: number }
    const mapped = mapper.mapStrengthRunnersAnamnese(parsed.data, {})
    const cp = macro.cyclePlan(mapped) as { weeks: number; phase_by_week: string[] }
    const fromRace = macro.weeksUntilRace?.(mapped) as number | null | undefined
    return {
      freq: a.weeklyDays ?? (a.availableDays.length ? new Set(a.availableDays).size : (mapped.training_days as unknown[]).length),
      tempo: mapped.session_duration_min,
      weeks: cp.weeks,
      phases: cp.phase_by_week,
      basis: fromRace != null ? 'data da prova' : a.planDuration != null ? 'duração do plano' : 'padrão do script',
      ...(a.planDuration != null ? { requestedWeeks: a.planDuration } : {}),
    }
  }
  const pkg = job.pkg ?? 'nxt-run-script'
  const per = await load(root, `packages/${pkg}/src/data/periodization.ts`)
  const a = coerceNumbers(job.anamnese)
  const fase = (s: number, left?: number) => String((per.weekPlan(a.modo, s, left) as { fase: string }).fase)
  if (a.modo === 'prova') {
    const total = typeof a.dataProva === 'string' ? weeksUntil(a.dataProva, today) : undefined
    if (!total) return { missingRaceDate: true }
    return { weeks: total, phases: Array.from({ length: total }, (_, i) => fase(i + 1, total - i)), basis: 'data da prova' }
  }
  const p = continuousPeriod((s) => fase(s))
  if (!p) throw new Error(`modo ${String(a.modo)}: o weekPlan do script não tem ciclo que se repita`)
  return { weeks: p, phases: Array.from({ length: p }, (_, i) => fase(i + 1)), basis: 'ciclo do modo contínuo' }
}

async function main() {
  // o stdout é o canal do resultado: log dos geradores vai para o stderr
  for (const k of ['log', 'info', 'warn', 'debug'] as const) console[k] = (...a: unknown[]) => process.stderr.write(`${a.map(String).join(' ')}\n`)
  let raw = ''
  for await (const c of process.stdin) raw += c
  const job = JSON.parse(raw) as ScriptJob | PlanJob
  const out = 'op' in job && job.op === 'plan' ? await plan(job) : await FAMILIES[job.family](job as ScriptJob)
  process.stdout.write(JSON.stringify(out))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  })
}
