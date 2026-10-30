// Worker do runner de script: roda via `tsx` num subprocesso com cwd no pacote do
// gerador (`<nxtapp-vps>/packages/<pkg>`, da main ou do worktree), importa o código do
// próprio repo — `src/{generate,render}.ts` do pacote, os mappers da anamnese e o
// `treino-parser` do Mastra — e devolve `{ markdown, json, seed, warnings }` em JSON no
// stdout. Sem LLM e sem rede: mesma entrada + mesma seed → mesmo treino.
//
// Entrada: um `ScriptJob` em JSON no stdin.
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
  /** Data de referência (AAAA-MM-DD) para "semanas até a prova"; default hoje. */
  today?: string
}

export type ScriptOutput = { markdown: string; json: unknown; seed: number; warnings: string[] }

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
const TEMPO_PERMITIDO: Record<string, number[]> = { iniciante: [30, 45, 60, 75], intermediario: [30, 45, 60, 75, 90], avancado: [60, 75, 90] }
const SEMANA_MAX: Record<string, number> = { iniciante: 6, intermediario: 5, avancado: 6 }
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
): { freq: number; tempo: number; semana: number; seed: number; dias?: number[]; lesoes?: string[] } {
  const { base, lesao } = liftPackageLevel(pkg)
  const permitido = TEMPO_PERMITIDO[base]
  const tempo = permitido.includes(mapped.tempo) ? mapped.tempo : (permitido.find((t) => t >= mapped.tempo) ?? permitido.at(-1)!)
  if (tempo !== mapped.tempo) warn.push(`tempo ${mapped.tempo} min ajustado para ${tempo} (limite do ${base})`)
  const sem = Math.min(semana, SEMANA_MAX[base])
  if (sem !== semana) warn.push(`semana ${semana} ajustada para ${sem} (o ${base} tem ${SEMANA_MAX[base]})`)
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
  let markdown: string = ren.render(gen.generate(liftScriptInputs(mapped, pkg, input.semana, input.seed, warnings)))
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

async function running(job: ScriptJob): Promise<ScriptOutput> {
  const { mastraRoot: root, pkg, input } = job
  const [gen, ren] = await Promise.all([load(root, `packages/${pkg}/src/generate.ts`), load(root, `packages/${pkg}/src/render.ts`)])
  const a = coerceNumbers(input.anamnese)
  const today = job.today ?? new Date().toISOString().slice(0, 10)
  const semanasAteProva = a.modo === 'prova' && typeof a.dataProva === 'string' ? weeksUntil(a.dataProva, today) : undefined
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

async function main() {
  // o stdout é o canal do resultado: log dos geradores vai para o stderr
  for (const k of ['log', 'info', 'warn', 'debug'] as const) console[k] = (...a: unknown[]) => process.stderr.write(`${a.map(String).join(' ')}\n`)
  let raw = ''
  for await (const c of process.stdin) raw += c
  const job = JSON.parse(raw) as ScriptJob
  const out = await FAMILIES[job.family](job)
  process.stdout.write(JSON.stringify(out))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  })
}
