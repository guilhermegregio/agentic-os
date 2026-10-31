// Selos por regra: a referência (fonte única ou script) contra cada cópia do gerador.
//   ✓ ok      — a cópia tem a regra com o mesmo valor
//   ✕ diff    — a cópia tem a regra com outro valor (o texto diz qual)
//   — missing — a cópia não tem a regra
// Cópia que não se aplica à regra (ou que não foi lida) não ganha chave em `Seals`.
//
// Comparação sem fuzzy: nomes só com trim, espaço duplo e NFC (`cleanName`); nome que
// não bate com a lista curada é "fora da lista curada", nunca sinônimo. Em VALORES
// (séries, reps, RIR, descanso…) o traço – / — vale como - ("2–3" = "2-3").
// Só se compara o campo que a cópia declara: se a skill não traz séries por tier em
// semana nenhuma, a célula de séries não ganha selo da skill.
import { copiesOf } from './copies.js'
import { generator } from './generators.js'
import { cleanName } from './markdown.js'
import type { ResolvedRules, RuleCopies, RulesReader, ValidatorEntry, VideoEntry } from './resolve.js'
import type {
  Constraints,
  InjuryRule,
  PeriodCell,
  PeriodWeek,
  Phase,
  ProductRules,
  RuleExercise,
  RuleSection,
  RunningMethod,
  RunningTemplate,
  Split,
  TierRule,
} from './types.js'

export type CopyId = 'skill' | 'script' | 'lesao' | 'video' | 'validador' | 'n8n'
export const COPY_IDS: CopyId[] = ['skill', 'script', 'lesao', 'video', 'validador', 'n8n']

export type Seal = { state: 'ok' | 'diff' | 'missing'; text?: string; ref?: string }
/** Chave ausente = a cópia não se aplica à regra. */
export type Seals = Partial<Record<CopyId, Seal>>

export type CellDiff = { cell: string; text: string }
export type CopyCounts = { ok: number; diff: number; missing: number }

/** Regra que está numa cópia e não na referência (ex.: exercício na skill e fora do script). */
type Extra = { extraIn?: CopyId[] }

export type ParityExercise = RuleExercise & { video: string | null; seals: Seals } & Extra
export type ParityInjuryRule = InjuryRule & { seals: Seals } & Extra
export type ParityWeek = PeriodWeek & { deload: boolean; seals: Seals; cellDiffs: CellDiff[] }

export type RulesParity = {
  generatorId: string
  origin: 'fonte-unica' | 'script'
  sourceErrors?: string[]
  /** Cópias que existem para o gerador (e foram lidas). */
  copies: CopyId[]
  /** Regras com alguma cópia diferente ou ausente (inclui as que só existem numa cópia). */
  divergent: number
  counts: Partial<Record<CopyId, CopyCounts>>
  tiers: (TierRule & { seals: Seals })[]
  exercises: ParityExercise[]
  splits: (Split & { outsideCurated: string[]; seals: Seals })[]
  phases: Phase[]
  periodization: ParityWeek[]
  constraints: Constraints & { seals: Seals }
  injuryRules?: ParityInjuryRule[]
  running?: { methods: (RunningMethod & { seals: Seals })[]; templates: (RunningTemplate & { seals: Seals })[] }
  /** Todo nome fora da lista curada, com onde apareceu (ex.: "skill:split 2x-v1"). */
  outsideCurated: { name: string; where: string }[]
}

const val = (s: unknown) => (s === undefined || s === null ? undefined : cleanName(String(s)).replace(/[–—]/g, '-'))
const same = (a: unknown, b: unknown) => val(a) === val(b)
const sameList = (a?: number[], b?: number[]) => JSON.stringify([...(a ?? [])].sort((x, y) => x - y)) === JSON.stringify([...(b ?? [])].sort((x, y) => x - y))
const weeksText = (w: Constraints['weeks']) => (!w ? '—' : w.kind === 'fixed' ? `${w.n} semanas` : w.kind === 'range' ? `${w.min}–${w.max} semanas (padrão ${w.default})` : 'conforme a data da prova')

const ok = (ref?: string): Seal => (ref ? { state: 'ok', ref } : { state: 'ok' })
const missing = (ref?: string, text?: string): Seal => ({ state: 'missing', ...(text ? { text } : {}), ...(ref ? { ref } : {}) })
const diff = (texts: string[], ref?: string): Seal => ({ state: 'diff', text: texts.join('; '), ...(ref ? { ref } : {}) })
/** Pior selo entre vários (diff > missing > ok), juntando os textos. */
function worst(seals: Seal[]): Seal | undefined {
  if (!seals.length) return undefined
  const d = seals.filter((s) => s.state === 'diff')
  if (d.length) return { ...d[0], text: d.map((s) => s.text).filter(Boolean).join('; ') }
  return seals.find((s) => s.state === 'missing') ?? seals[0]
}

/** Uma cópia comparável do tipo `ProductRules` (skill, script ou um dos `lesao`). */
type RulesCopy = { copy: CopyId; label: string; rules: ProductRules }

export function compareRules(ref: ResolvedRules, copies: RuleCopies): RulesParity {
  const g = generator(ref.rules.generatorId)
  const r = ref.rules
  const map = copiesOf(g.id)
  const refOf = (copy: CopyId, section: RuleSection) => {
    const c = map.find((x) => x.copy === copy && x.covers.includes(section))
    return c ? `${c.repo}:${c.path}${c.symbol ? `#${c.symbol}` : ''}` : undefined
  }
  const applies = (copy: CopyId, section: RuleSection) => map.some((x) => x.copy === copy && x.covers.includes(section))
  const scriptIsRef = ref.origin === 'script'

  // Cópias no formato ProductRules. Lesão: no gerador base é o par -lesao inteiro; no
  // gerador -lesao é a parte de lesão da própria skill (status por região e regras).
  const rulesCopies: RulesCopy[] = []
  if (copies.skill) rulesCopies.push({ copy: 'skill', label: 'skill', rules: copies.skill })
  rulesCopies.push({ copy: 'script', label: 'script', rules: copies.script })
  for (const l of copies.lesao ?? []) rulesCopies.push({ copy: 'lesao', label: `lesão (${l.origin})`, rules: l })
  const ofSection = (section: RuleSection) => rulesCopies.filter((c) => applies(c.copy, section) && !(c.copy === 'lesao' && g.kind === 'lesao'))

  /** Junta os selos de várias cópias do mesmo id (o `lesao` do base tem script e skill). */
  const seal = (section: RuleSection, per: (c: RulesCopy) => Seal | null): Seals => {
    const out: Seals = {}
    const by = new Map<CopyId, Seal[]>()
    for (const c of ofSection(section)) {
      if (c.copy === 'script' && scriptIsRef) {
        by.set('script', [ok(refOf('script', section))])
        continue
      }
      const s = per(c)
      if (s) by.set(c.copy, [...(by.get(c.copy) ?? []), { ...s, ...(refOf(c.copy, section) ? { ref: refOf(c.copy, section) } : {}) }])
    }
    for (const [k, v] of by) {
      const w = worst(v)
      if (w) out[k] = w
    }
    return out
  }
  const tag = (c: RulesCopy, text: string) => (c.copy === 'lesao' ? `${c.label}: ${text}` : text)

  // ---- lista curada ----
  const curated = new Set(r.exercises.map((e) => e.name))
  const outsideCurated: RulesParity['outsideCurated'] = []
  const outside = (names: string[], where: string) => {
    const out = [...new Set(names.map(cleanName).filter((n) => n && !curated.has(n)))]
    for (const name of out) if (!outsideCurated.some((x) => x.name === name && x.where === where)) outsideCurated.push({ name, where })
    return out
  }

  const videoBy = new Map((copies.video ?? []).map((v) => [v.name, v] as [string, VideoEntry]))
  const validatorBy = new Map((copies.validador ?? []).map((v) => [v.name, v] as [string, ValidatorEntry]))
  // o próprio n8n compara `name.trim().toLowerCase()` com o CURATED_EN: mesma regra aqui
  const n8nKey = (s: string) => cleanName(s).toLowerCase()
  const n8nSet = copies.n8n ? new Set(copies.n8n.map(n8nKey)) : null
  const exerciseSeals = (e: RuleExercise): Seals => {
    const s = seal('exercises', (c) => {
      const x = c.rules.exercises.find((y) => y.name === e.name)
      if (!x) return missing(undefined, tag(c, 'não está na lista'))
      const d: string[] = []
      if (!same(x.tier, e.tier)) d.push(tag(c, `tier ${x.tier}`))
      if (x.type !== undefined && e.type !== undefined && !same(x.type, e.type)) d.push(tag(c, `tipo ${x.type}`))
      return d.length ? diff(d) : ok()
    })
    if (g.kind === 'lesao' && copies.skill && applies('lesao', 'injury')) {
      const blocked = (x?: RuleExercise) => Object.entries(x?.injury ?? {}).filter(([, m]) => m.status === 'bloqueado').map(([k]) => k).sort()
      const x = copies.skill.exercises.find((y) => y.name === e.name)
      const ref = refOf('lesao', 'injury')
      if (!x) s.lesao = missing(ref, 'não está na tier-list de substituições')
      else if (e.injury || x.injury) {
        const [a, b] = [blocked(e), blocked(x)]
        s.lesao = a.join() === b.join() ? ok(ref) : diff([`bloqueado em ${b.length ? b.join(', ') : '—'}`], ref)
      }
    }
    if (copies.video && applies('video', 'exercises')) s.video = videoBy.has(e.name) ? ok(refOf('video', 'exercises')) : missing(refOf('video', 'exercises'), 'sem vídeo no catálogo')
    if (copies.validador && applies('validador', 'exercises')) {
      const v = validatorBy.get(e.name)
      const ref = refOf('validador', 'exercises')
      if (!v) s.validador = missing(ref)
      else {
        const d = [...(same(v.tier, e.tier) ? [] : [`tier ${v.tier}`]), ...(v.type && e.type && !same(v.type, e.type) ? [`tipo ${v.type}`] : [])]
        s.validador = d.length ? diff(d, ref) : ok(ref)
      }
    }
    if (n8nSet && applies('n8n', 'exercises')) {
      const en = videoBy.get(e.name)?.nameEn
      const ref = refOf('n8n', 'exercises')
      s.n8n = en && n8nSet.has(n8nKey(en)) ? ok(ref) : missing(ref, en ? `"${en}" não está no CURATED_EN` : 'sem nome em inglês no catálogo de vídeos')
    }
    return s
  }
  const exercises: ParityExercise[] = r.exercises.map((e) => ({ ...e, video: videoBy.get(e.name)?.video ?? null, seals: exerciseSeals(e) }))
  // na cópia e fora da lista curada (skill, e o script quando a referência é a fonte única)
  for (const c of ofSection('exercises')) {
    if (c.copy === 'lesao') continue
    for (const x of c.rules.exercises) {
      if (curated.has(x.name)) continue
      outside([x.name], `${c.copy}:lista curada`)
      const row = exercises.find((e) => e.extraIn && e.name === x.name)
      if (row) {
        row.extraIn!.push(c.copy)
        row.seals[c.copy] = diff(['fora da lista curada'], refOf(c.copy, 'exercises'))
        continue
      }
      const seals: Seals = { [c.copy]: diff(['fora da lista curada'], refOf(c.copy, 'exercises')) }
      if (scriptIsRef && c.copy !== 'script') seals.script = missing(refOf('script', 'exercises'))
      exercises.push({ ...x, video: videoBy.get(x.name)?.video ?? null, seals, extraIn: [c.copy] })
    }
  }
  for (const v of copies.validador ?? []) if (!curated.has(v.name)) outside([v.name], 'validador:tier-list')

  // ---- tiers ----
  const TIER_FIELDS = ['label', 'role', 'reps', 'rest', 'cadence'] as const
  const tiers = r.tiers.map((t) => ({
    ...t,
    seals: seal('tiers', (c) => {
      const x = c.rules.tiers.find((y) => y.tier === t.tier)
      if (!x) return missing()
      const d = TIER_FIELDS.filter((f) => t[f] !== undefined && x[f] !== undefined && !same(t[f], x[f])).map((f) => tag(c, `${f} ${x[f]}`))
      return d.length ? diff(d) : ok()
    }),
  }))

  // ---- splits (por frequência) ----
  const splits = r.splits.map((s) => {
    const names = (x: Split) => x.days.flatMap((d) => d.exercises)
    const out = outside(names(s), `referência:split ${s.id}`)
    const seals = seal('splits', (c) => {
      const matching = c.rules.splits.filter((x) => x.freq === s.freq)
      if (!matching.length) return missing(undefined, tag(c, `sem split ${s.freq}x`))
      const off = matching.flatMap((x) => outside(names(x), `${c.copy}:split ${x.id}`))
      out.push(...off.filter((n) => !out.includes(n)))
      return off.length ? diff([tag(c, `fora da lista curada: ${[...new Set(off)].join(', ')}`)]) : ok()
    })
    return { ...s, outsideCurated: out, seals }
  })

  // ---- periodização (célula a célula) ----
  const FIELDS = ['sets', 'reps', 'rir'] as const
  const deloadOf = (rules: ProductRules, w: PeriodWeek) => rules.phases.find((p) => p.id === w.phaseId)?.deload ?? false
  const periodization: ParityWeek[] = r.periodization.map((w) => {
    const cellDiffs: CellDiff[] = []
    const seals = seal('periodization', (c) => {
      const declared = new Set(c.rules.periodization.flatMap((x) => Object.values(x.byTier).flatMap((cell) => Object.keys(cell))))
      const x = c.rules.periodization.find((y) => y.week === w.week)
      if (!x) return missing(undefined, tag(c, `sem a S${w.week}`))
      const d: CellDiff[] = []
      for (const [tier, cell] of Object.entries(w.byTier))
        for (const f of FIELDS) {
          if (cell[f] === undefined || !declared.has(f)) continue
          const v = x.byTier[tier]?.[f as keyof PeriodCell]
          if (!same(v, cell[f])) d.push({ cell: `${tier}.${f}`, text: `${c.label}: ${v ?? '—'}` })
        }
      if (w.volume !== undefined && x.volume !== undefined && !same(w.volume, x.volume)) d.push({ cell: 'volume', text: `${c.label}: ${x.volume}` })
      if (deloadOf(c.rules, x) !== deloadOf(r, w)) d.push({ cell: 'deload', text: `${c.label}: ${deloadOf(c.rules, x) ? 'deload' : 'sem deload'}` })
      cellDiffs.push(...d)
      return d.length ? diff(d.map((x) => `${x.cell} ${x.text}`)) : ok()
    })
    return { ...w, deload: deloadOf(r, w), seals, cellDiffs }
  })

  // ---- restrições ----
  const k = r.constraints
  const constraints = {
    ...k,
    seals: seal('constraints', (c) => {
      const x = c.rules.constraints
      if (!x.weeks && !x.daysPerWeek && !x.durations) return missing()
      const d: string[] = []
      if (k.weeks && x.weeks && JSON.stringify(k.weeks) !== JSON.stringify(x.weeks)) d.push(tag(c, `semanas ${weeksText(x.weeks)}`))
      if (k.daysPerWeek && x.daysPerWeek && !sameList(k.daysPerWeek, x.daysPerWeek)) d.push(tag(c, `dias ${x.daysPerWeek.join(', ')}`))
      if (k.durations && x.durations && !sameList(k.durations, x.durations)) d.push(tag(c, `durações ${x.durations.join(', ')}`))
      return d.length ? diff(d) : ok()
    }),
  }

  // ---- lesão: regras por região ----
  let injuryRules: ParityInjuryRule[] | undefined
  if (g.kind === 'lesao') {
    const key = (x: InjuryRule) => `${cleanName(x.region)}|${cleanName(x.category)}|${cleanName(x.text)}`
    const lesaoRef = refOf('lesao', 'injury')
    const copy = copies.skill?.injuryRules
    injuryRules = (r.injuryRules ?? []).map((x) => {
      const seals: Seals = {}
      if (scriptIsRef) seals.script = ok(refOf('script', 'injury'))
      if (copy) seals.lesao = copy.some((y) => key(y) === key(x)) ? ok(lesaoRef) : missing(lesaoRef)
      return { ...x, seals }
    })
    for (const y of copy ?? [])
      if (!injuryRules.some((x) => key(x) === key(y)))
        injuryRules.push({ ...y, seals: { lesao: diff(['não está na referência'], lesaoRef), ...(scriptIsRef ? { script: missing(refOf('script', 'injury'), 'o script não exporta as regras por região') } : {}) }, extraIn: ['lesao'] })
  }

  // ---- corrida: métodos e templates ----
  let running: RulesParity['running']
  if (r.running) {
    const tKey = (t: RunningTemplate) => `${t.limitante}|${t.objetivo}`
    const grid = (t: RunningTemplate) => JSON.stringify(Object.fromEntries(Object.entries(t.grids).map(([f, days]) => [f, days.map((d) => val(d))])))
    running = {
      methods: r.running.methods.map((m) => ({
        ...m,
        seals: seal('running', (c) => (c.rules.running?.methods.some((x) => cleanName(x.name) === cleanName(m.name)) ? ok() : missing())),
      })),
      templates: r.running.templates.map((t) => ({
        ...t,
        seals: seal('running', (c) => {
          const x = c.rules.running?.templates.find((y) => tKey(y) === tKey(t))
          if (!x) return missing()
          return grid(x) === grid(t) ? ok() : diff([`grade semanal diferente na ${c.label}`])
        }),
      })),
    }
  }

  // ---- contagens ----
  const rows: { seals: Seals; extraIn?: CopyId[] }[] = [
    ...tiers,
    ...exercises,
    ...splits,
    ...periodization,
    constraints,
    ...(injuryRules ?? []),
    ...(running ? [...running.methods, ...running.templates] : []),
  ]
  const counts: RulesParity['counts'] = {}
  let divergent = 0
  for (const row of rows) {
    const states = Object.entries(row.seals) as [CopyId, Seal][]
    if (row.extraIn?.length || states.some(([, s]) => s.state !== 'ok')) divergent++
    for (const [c, s] of states) {
      const n = (counts[c] ??= { ok: 0, diff: 0, missing: 0 })
      n[s.state]++
    }
  }
  const present = new Set<CopyId>(rows.flatMap((x) => Object.keys(x.seals) as CopyId[]))

  return {
    generatorId: g.id,
    origin: ref.origin,
    ...(ref.sourceErrors ? { sourceErrors: ref.sourceErrors } : {}),
    copies: COPY_IDS.filter((c) => present.has(c)),
    divergent,
    counts,
    tiers,
    exercises,
    splits,
    phases: r.phases,
    periodization,
    constraints,
    ...(injuryRules ? { injuryRules } : {}),
    ...(running ? { running } : {}),
    outsideCurated,
  }
}

/** Referência + cópias do gerador, comparadas. */
export async function rulesParity(reader: RulesReader, generatorId: string): Promise<RulesParity> {
  const [ref, copies] = await Promise.all([reader.resolve(generatorId), reader.copies(generatorId)])
  return compareRules(ref, copies)
}
