// Validações de um ciclo (S1…SN, mesma seed) contra as regras do PRÓPRIO produto:
// séries/reps/RIR pela `periodization`, deload só onde o produto tem e reduzindo o
// volume, exercícios mantidos com a mesma seed e nenhuma semana vazia. Cada falha traz a
// evidência e as semanas afetadas; `mismatches` é a célula exata (semana × exercício ×
// campo) com o valor que veio e o que a regra pede.
import type { ProductRules } from '@agentic-os/nxt-domain'
import { slug } from './cycle.js'
import type { CycleCheck, CycleMismatch, CycleWeek } from './types.js'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim())

/** Exercício normalizado de qualquer produto: posição (dia × índice), tier e prescrição. */
export type CycleExercise = { day: number; idx: number; name: string; tier?: string; sets: string; reps: string; rir: string }

/** Exercícios do `json` do run: musculação (`workouts[].exercises`) ou Força p/ Corredores (`sessions[].items`). */
export function exercisesOf(json: unknown, rules: Pick<ProductRules, 'exercises'>): CycleExercise[] {
  if (!isObj(json)) return []
  const tierOf = new Map(rules.exercises.map((e) => [slug(e.name), e.tier]))
  const out: CycleExercise[] = []
  for (const [di, w] of arr(json.workouts).entries()) {
    const day = typeof w.sessionDay === 'number' ? w.sessionDay : di + 1
    for (const [i, e] of arr(w.exercises).entries()) {
      const name = str(e.name_br ?? e.name)
      out.push({ day, idx: i, name, tier: tierOf.get(slug(name)), sets: str(e.sets), reps: str(e.reps), rir: str(e.rer ?? e.rir) })
    }
  }
  for (const [si, s] of arr(json.sessions).entries()) {
    const day = typeof s.order === 'number' ? s.order : si + 1
    for (const [i, it] of arr(s.items).entries()) {
      const name = str(it.name)
      out.push({ day, idx: i, name, tier: str(it.tier) || tierOf.get(slug(name)), sets: str(it.sets), reps: str(it.reps), rir: str(it.rir ?? it.rer) })
    }
  }
  return out
}

/** Sessões da semana (o que "vazia" quer dizer em cada produto). */
function sessionsOf(json: unknown): number {
  if (!isObj(json)) return 0
  const workouts = arr(json.workouts).filter((w) => arr(w.exercises).length)
  const sessions = arr(json.sessions).filter((s) => arr(s.items).length || arr(s.blocks).length || s.method)
  return workouts.length + sessions.length
}

const firstNum = (s: string) => {
  const m = /\d+(?:[.,]\d+)?/.exec(s)
  return m ? Number(m[0].replace(',', '.')) : null
}

/** Volume da semana: Σ séries × reps (reps não numéricas contam só as séries); corrida: % do alvo. */
export function volumeOf(json: unknown, rules: Pick<ProductRules, 'exercises'>): number | null {
  if (isObj(json) && typeof json.volumePct === 'number') return json.volumePct
  const ex = exercisesOf(json, rules)
  if (!ex.length) {
    // corrida sem volumePct: minutos estimados das sessões
    const mins = arr(isObj(json) ? json.sessions : []).map((s) => (Array.isArray(s.durationMin) ? Number(s.durationMin[1] ?? s.durationMin[0]) : NaN)).filter((n) => Number.isFinite(n))
    return mins.length ? mins.reduce((a, b) => a + b, 0) : null
  }
  return ex.reduce((n, e) => {
    const sets = firstNum(e.sets) ?? 0
    const reps = /^\d+(\s*[-–]\s*\d+)?$/.test(e.reps) ? firstNum(e.reps) : null
    return n + sets * (reps ?? 1)
  }, 0)
}

/** "8", "8-10", "8–10", "0-1" → [min, max]; `null` para o que não é número. */
export function range(s: string): [number, number] | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:[-–a]\s*(\d+(?:[.,]\d+)?))?\s*$/.exec(s)
  if (!m) return null
  const a = Number(m[1].replace(',', '.'))
  const b = m[2] ? Number(m[2].replace(',', '.')) : a
  return [Math.min(a, b), Math.max(a, b)]
}

/** O valor que veio está dentro do que a regra pede? Texto não numérico dos dois lados: igualdade. */
export function fits(got: string, want: string): boolean {
  const w = range(want)
  const g = range(got)
  if (!w || !g) return got.trim().toLowerCase() === want.trim().toLowerCase()
  return g[0] >= w[0] && g[1] <= w[1]
}

/** Reps por tempo ("30s", "45 s"): exercício isométrico. */
export const isTimed = (reps: string) => /^\d+\s*s(eg)?$/i.test(reps.trim())

const FIELDS = [
  ['sets', 'séries'],
  ['reps', 'reps'],
  ['rir', 'RIR'],
] as const

/** Células que fogem da periodização do produto (uma por semana × exercício × campo). */
export function cycleMismatches(weeks: CycleWeek[], rules: ProductRules): CycleMismatch[] {
  const out: CycleMismatch[] = []
  const seen = new Set<string>()
  for (const w of weeks) {
    if (w.status !== 'ok') continue
    const pw = rules.periodization.find((p) => p.week === w.semana)
    if (!pw) continue
    for (const e of exercisesOf(w.json, rules)) {
      const cell = e.tier ? pw.byTier[e.tier] : undefined
      // isométrico (reps em segundos) tem progressão própria: fora da tabela de séries × reps × RIR
      if (!cell || isTimed(e.reps)) continue
      for (const [field] of FIELDS) {
        const want = cell[field]
        if (want === undefined || want === '' || want === '—') continue
        const got = e[field]
        const k = `${w.semana}|${e.name}|${field}`
        if (!fits(got, want) && !seen.has(k)) {
          seen.add(k)
          out.push({ semana: w.semana, exercise: e.name, field, got: got || '—', want })
        }
      }
    }
  }
  return out
}

/** Tier de cada posição (`<dia>-<índice>`) da primeira semana gerada. */
export function slotTiers(weeks: CycleWeek[], rules: ProductRules): Record<string, string> {
  const first = weeks.find((w) => w.status === 'ok')
  const out: Record<string, string> = {}
  for (const e of first ? exercisesOf(first.json, rules) : []) if (e.tier) out[`${e.day}-${e.idx}`] = e.tier
  return out
}

const weeksText = (ws: number[]) => ws.map((s) => `S${s}`).join(', ')

/** As validações do ciclo, no formato da tela (`{ text, passed, evidence, weeks? }`). */
export function cycleChecks(weeks: CycleWeek[], rules: ProductRules, mismatches = cycleMismatches(weeks, rules)): CycleCheck[] {
  const checks: CycleCheck[] = []
  const ok = weeks.filter((w) => w.status === 'ok')
  const n = weeks.length

  const failed = weeks.filter((w) => w.status === 'failed').map((w) => w.semana)
  const running = weeks.filter((w) => w.status === 'running').map((w) => w.semana)
  checks.push({
    text: 'Todas as semanas do ciclo foram geradas',
    passed: !failed.length && !running.length,
    evidence: failed.length ? `falharam: ${weeksText(failed)}` : running.length ? `ainda gerando: ${weeksText(running)}` : `${ok.length}/${n} semanas`,
    ...(failed.length || running.length ? { weeks: [...failed, ...running] } : {}),
  })

  // periodização: só os campos que a regra do produto declara
  for (const [field, label] of FIELDS) {
    const declared = rules.periodization.some((p) => Object.values(p.byTier).some((c) => c[field] !== undefined))
    if (!declared) continue
    const bad = mismatches.filter((m) => m.field === field)
    const ws = [...new Set(bad.map((m) => m.semana))].sort((a, b) => a - b)
    const sample = [...new Set(bad.map((m) => `S${m.semana} ${m.exercise}: ${label} ${m.got} (pede ${m.want})`))].slice(0, 4)
    checks.push({
      text: `${label[0].toUpperCase()}${label.slice(1)} de cada semana conferem com a periodização do produto`,
      passed: !bad.length,
      evidence: bad.length ? `${bad.length} célula(s) fora: ${sample.join(' · ')}` : `${ok.length}/${n} semanas`,
      ...(ws.length ? { weeks: ws } : {}),
    })
  }

  // deload: só onde o produto tem
  const hasDeload = rules.phases.some((p) => p.deload)
  if (hasDeload) {
    const bad: number[] = []
    const ev: string[] = []
    for (const w of weeks) {
      if (!w.deload || w.semana === 1 || w.status !== 'ok') continue
      const prev = weeks.find((x) => x.semana === w.semana - 1)
      if (!prev || prev.status !== 'ok') continue
      const [a, b] = [volumeOf(prev.json, rules), volumeOf(w.json, rules)]
      if (a == null || b == null) continue
      ev.push(`S${prev.semana} ${a} → S${w.semana} ${b}${a ? ` (${Math.round((b / a - 1) * 100)}%)` : ''}`)
      if (!(b < a)) bad.push(w.semana)
    }
    if (ev.length)
      checks.push({ text: 'O deload reduz o volume em relação à semana anterior', passed: !bad.length, evidence: `volume ${ev.join(' · ')}`, weeks: weeks.filter((w) => w.deload).map((w) => w.semana) })
  } else {
    // o json do gerador não pode marcar deload num produto que não o tem
    const marked = ok.filter((w) => isObj(w.json) && (w.json.deload === true || /deload/i.test(str(isObj(w.json.metadata) ? w.json.metadata.fase : w.json.phase))))
    checks.push({
      text: 'Nenhuma semana aparece como deload (o produto não tem deload)',
      passed: !weeks.some((w) => w.deload) && !marked.length,
      evidence: marked.length ? `o gerador marcou deload em ${weeksText(marked.map((w) => w.semana))}` : `fases: ${[...new Set(weeks.map((w) => w.fase))].join(', ')}`,
      ...(marked.length ? { weeks: marked.map((w) => w.semana) } : {}),
    })
  }

  // mesma seed → mesmos exercícios (Força p/ Corredores: o bloco de força é o mesmo dentro da fase)
  const withEx = ok.filter((w) => exercisesOf(w.json, rules).length)
  if (withEx.length > 1) {
    const perPhase = rules.phases.some((p) => p.params)
    const names = (w: CycleWeek) => {
      const ex = exercisesOf(w.json, rules)
      const strength = perPhase ? ex.filter((e) => /strength|forca/i.test(rules.exercises.find((r) => slug(r.name) === slug(e.name))?.type ?? '')) : ex
      return new Set((strength.length ? strength : ex).map((e) => e.name))
    }
    const changed: number[] = []
    const diffs: string[] = []
    for (const w of withEx) {
      const ref = perPhase ? withEx.find((x) => x.phaseId === w.phaseId)! : withEx[0]
      if (ref === w) continue
      const [a, b] = [names(ref), names(w)]
      const out = [...a].filter((x) => !b.has(x))
      const inn = [...b].filter((x) => !a.has(x))
      if (out.length || inn.length) {
        changed.push(w.semana)
        diffs.push(`S${w.semana}: ${[...out.map((x) => `−${x}`), ...inn.map((x) => `+${x}`)].slice(0, 3).join(', ')}`)
      }
    }
    const total = names(withEx[0]).size
    checks.push({
      text: perPhase ? 'Com a mesma seed, o bloco de força se mantém dentro de cada fase' : 'Com a mesma seed, os exercícios se mantêm em todas as semanas',
      passed: !changed.length,
      evidence: changed.length ? diffs.slice(0, 4).join(' · ') : `${total} exercícios iguais de S${withEx[0].semana} a S${withEx.at(-1)!.semana}`,
      ...(changed.length ? { weeks: changed } : {}),
    })
  }

  const empty = ok.filter((w) => !sessionsOf(w.json)).map((w) => w.semana)
  checks.push({ text: 'Nenhuma semana está vazia', passed: !empty.length, evidence: empty.length ? `sem sessão: ${weeksText(empty)}` : `${ok.length}/${ok.length} semanas com sessões`, ...(empty.length ? { weeks: empty } : {}) })
  return checks
}

/** O que mudou numa semana entre a main e o trabalho (por exercício e campo). */
export function weekChanges(main: unknown, work: unknown, rules: ProductRules, max = 12): string[] {
  const [a, b] = [exercisesOf(main, rules), exercisesOf(work, rules)]
  const key = (e: CycleExercise) => `${e.day}-${e.idx}`
  const byKey = new Map(b.map((e) => [key(e), e]))
  const out = new Set<string>()
  for (const e of a) {
    const o = byKey.get(key(e))
    if (!o) {
      out.add(`dia ${e.day}: −${e.name}`)
      continue
    }
    if (o.name !== e.name) out.add(`dia ${e.day}: ${e.name} → ${o.name}`)
    for (const [f, label] of FIELDS) if (e[f] !== o[f]) out.add(`${e.name}: ${label} ${e[f] || '—'} → ${o[f] || '—'}`)
  }
  const aKeys = new Set(a.map(key))
  for (const o of b) if (!aKeys.has(key(o))) out.add(`dia ${o.day}: +${o.name}`)
  if (!a.length && !b.length && JSON.stringify(main) !== JSON.stringify(work)) out.add('treino diferente')
  return [...out].slice(0, max)
}
