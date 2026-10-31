// Mudança nas regras de um gerador, sem gravar nada: validação de `RuleChange[]` contra a
// regra da MAIN (o que está no ar), o checklist de cópias (derivado de `copiesOf`), o
// resumo antes → depois, as divergências entre cópias (consolidar), a regra a alinhar e a
// diferença regra a regra entre a main e o worktree de um trabalho.
//
// Quem aplica a mudança é sempre o operador, no worktree do trabalho `regras`. A T07
// reaproveita `validateChanges` para as propostas que o operador monta a partir de anexos.
//
// Lista curada sem sinônimo: o nome de um exercício novo tem que estar no catálogo do app
// exatamente como lá (só trim, espaço duplo e NFC). Nome fora é recusado; nada de
// "você quis dizer".
import { copiesOf, generator as generatorSpec, type ProductRules, type RuleSection, type WeeksRule } from '@agentic-os/nxt-domain'
import type { ChangeSetPreview, CopyItem, GeneratorRules, RuleChange, RuleDiffRow, RulesWorkMode, Seals } from './types.js'

/** Entrada do catálogo do app usada na validação (`GET /api/catalog/exercises`). */
export type CatalogEntry = { name: string; group?: string; video: string | null }

export type ValidatedChanges = {
  /** As mudanças aceitas, normalizadas (nome limpo, `from` lido da main, vídeo do catálogo), na ordem original. */
  changes: RuleChange[]
  /** Índice (na lista recebida) e motivo em pt-BR. */
  rejected: { index: number; reason: string }[]
  warnings: string[]
}

const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()
const FIELD = { sets: 'séries', reps: 'reps', rir: 'RIR' } as const
const FIELDS = Object.keys(FIELD) as (keyof typeof FIELD)[]
const DASH = '—'

/** "Musculação — intermediário" → "intermediário" (o nome curto do gerador nas mensagens). */
export function shortLabel(generatorId: string): string {
  const label = generatorSpec(generatorId).label
  return label.includes(' — ') ? label.split(' — ').slice(1).join(' — ') : label
}

/** Última semana permitida pelo gerador; `null` = a regra não declara as semanas. */
export function maxWeek(rules: ProductRules): number | null {
  const w: WeeksRule | undefined = rules.constraints.weeks
  if (w?.kind === 'fixed') return w.n
  if (w?.kind === 'range') return w.max
  return rules.periodization.length ? Math.max(...rules.periodization.map((p) => p.week)) : null
}

/** Tiers do gerador (os declarados; sem declaração, os da lista curada). */
export function tiersOf(rules: ProductRules): string[] {
  const declared = rules.tiers.map((t) => t.tier)
  return declared.length ? declared : [...new Set(rules.exercises.map((e) => e.tier))]
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/**
 * Valida um change-set contra a regra do gerador na main e o catálogo do app.
 *
 * - `add`: o nome existe no catálogo, exato, e ainda não está na lista curada ("já está");
 * - `remove`/`tier`: o exercício está na lista curada;
 * - `tier`/`add`: o tier existe no gerador;
 * - `period`: a semana está em 1..N do gerador e o tier e o campo existem.
 */
export function validateChanges(rules: ProductRules, catalog: CatalogEntry[] | null, input: unknown): ValidatedChanges {
  const out: ValidatedChanges = { changes: [], rejected: [], warnings: [] }
  if (!Array.isArray(input)) {
    out.rejected.push({ index: -1, reason: 'a mudança tem que ser uma lista' })
    return out
  }
  const tiers = tiersOf(rules)
  const curated = new Map(rules.exercises.map((e) => [clean(e.name), e]))
  const byName = new Map((catalog ?? []).map((c) => [clean(c.name), c]))
  const seen = new Set<string>()
  const short = shortLabel(rules.generatorId)
  const N = maxWeek(rules)

  input.forEach((raw: unknown, index) => {
    const reject = (reason: string) => out.rejected.push({ index, reason })
    const c = (raw ?? {}) as Record<string, unknown>
    const kind = c.kind
    const exercise = clean(str(c.exercise))
    const key = kind === 'period' ? `p:${c.week}:${c.field}:${c.tier}` : `x:${exercise}`
    if (seen.has(key)) return reject('mudança repetida: já existe outra para a mesma regra')

    if (kind === 'add') {
      if (!exercise) return reject('escolha o exercício no catálogo')
      if (curated.has(exercise)) return reject(`“${exercise}” já está na lista curada`)
      if (!catalog) return reject('o catálogo do app não foi encontrado: não dá para conferir o nome')
      const hit = byName.get(exercise)
      if (!hit) return reject(`“${exercise}”: o nome não está na lista do catálogo do app`)
      const tier = clean(str(c.tier))
      if (!tiers.includes(tier)) return reject(`o tier ${tier || DASH} não existe no ${short} (tiers: ${tiers.join(', ')})`)
      const group = clean(str(c.group)) || hit.group
      seen.add(key)
      if (!hit.video) out.warnings.push(`“${hit.name}”: sem vídeo no card`)
      out.changes.push({ kind: 'add', exercise: hit.name, tier, ...(group ? { group } : {}), video: hit.video })
      return
    }

    if (kind === 'remove' || kind === 'tier') {
      const ex = curated.get(exercise)
      if (!ex) return reject(`“${exercise || DASH}” não está na lista curada do ${short}`)
      if (kind === 'remove') {
        seen.add(key)
        out.changes.push({ kind: 'remove', exercise: ex.name })
        return
      }
      const to = clean(str(c.to))
      if (!tiers.includes(to)) return reject(`o tier ${to || DASH} não existe no ${short} (tiers: ${tiers.join(', ')})`)
      if (to === ex.tier) return reject(`“${ex.name}” já é tier ${to}`)
      seen.add(key)
      out.changes.push({ kind: 'tier', exercise: ex.name, from: ex.tier, to })
      return
    }

    if (kind === 'period') {
      const week = Number(c.week)
      const field = c.field as keyof typeof FIELD
      const tier = clean(str(c.tier))
      if (!Number.isInteger(week) || week < 1) return reject(`semana inválida: ${String(c.week)}`)
      if (N !== null && week > N) return reject(`o ciclo do ${short} tem ${N} semanas`)
      const w = rules.periodization.find((p) => p.week === week)
      if (!w) return reject(`a semana ${week} não está na periodização do ${short}`)
      if (!FIELDS.includes(field)) return reject(`campo inválido: ${String(c.field)} (use séries, reps ou RIR)`)
      if (!tiers.includes(tier) && !(tier in w.byTier)) return reject(`o tier ${tier || DASH} não existe no ${short} (tiers: ${tiers.join(', ')})`)
      const to = clean(str(c.to))
      if (!to) return reject(`semana ${week}, ${FIELD[field]} do tier ${tier}: o valor novo está vazio`)
      const from = w.byTier[tier]?.[field] ?? ''
      if (clean(from) === to) return reject(`semana ${week}, ${FIELD[field]} do tier ${tier} já é ${to}`)
      seen.add(key)
      out.changes.push({ kind: 'period', week, field, tier, from, to })
      return
    }

    reject(`mudança desconhecida: ${String(kind ?? DASH)}`)
  })
  return out
}

/** Uma linha do resumo, com antes → depois (— = não tem). */
export function describeChange(c: RuleChange): string {
  if (c.kind === 'add') return `Adicionar “${c.exercise}”: ${DASH} → tier ${c.tier}${c.group ? ` (${c.group})` : ''}${c.video ? '' : ' · sem vídeo'}`
  if (c.kind === 'remove') return `Remover “${c.exercise}” da lista curada: na lista → ${DASH}`
  if (c.kind === 'tier') return `“${c.exercise}”: tier ${c.from} → ${c.to}`
  return `Semana ${c.week}, ${FIELD[c.field]} do tier ${c.tier}: ${c.from || DASH} → ${c.to}`
}

/** Resumo para mudança ainda não validada (item recusado também ganha linha). */
function describeRaw(raw: unknown): string {
  const c = (raw ?? {}) as Record<string, unknown>
  if (c.kind === 'add' || c.kind === 'remove' || c.kind === 'tier' || c.kind === 'period') {
    try {
      return describeChange({ from: '', to: '', tier: '', ...c } as RuleChange)
    } catch {
      /* cai no genérico */
    }
  }
  return `mudança ${String(c.kind ?? DASH)}`
}

/** Seções da regra que o change-set toca. */
export function sectionsOf(changes: RuleChange[]): RuleSection[] {
  const s = new Set<RuleSection>()
  for (const c of changes) {
    if (c.kind === 'period') s.add('periodization')
    else s.add('exercises')
    if (c.kind === 'remove') s.add('splits')
  }
  return [...s]
}

const FILE_WHAT: [RegExp, string][] = [
  [/tier-list-substituicoes\.md$/, 'status por região (✅/⚠/🚫) e substitutos do exercício'],
  [/tier-list\.md$/, 'tabela de exercícios (nome, tier, grupo)'],
  [/periodizacao\.md$/, 'tabela semana × tier (séries, reps, RIR)'],
  [/parametros(-lesao)?\.md$/, 'parâmetros por tier e restrições'],
  [/splits-\d+x\.md$/, 'variações de split que citam o exercício'],
  [/regras-por-regiao\.md$/, 'regras por região'],
  [/tier-list\.ts$/, 'CATALOG do script'],
  [/periodization\.ts$/, 'periodização do script'],
  [/params\.ts$/, 'parâmetros do script'],
  [/splits\.ts$/, 'variações do script'],
  [/lesao\.ts$/, 'bloqueios por região do script'],
]

function whatOf(copy: CopyItem['copy'], path: string, symbol: string | undefined, mode: RulesWorkMode): string {
  const file = FILE_WHAT.find(([re]) => re.test(path))?.[1] ?? 'regra copiada'
  switch (copy) {
    case 'fonte-unica':
      return mode === 'consolidar' ? 'criar a fonte única a partir do rascunho do script (validado pelo zod)' : 'fonte única: mudar primeiro aqui'
    case 'skill':
      return `skill: ${file}`
    case 'script':
      return `script: ${file}${symbol ? ` (${symbol})` : ''}`
    case 'lesao':
      return `cópia na versão com/sem lesão: ${file}`
    case 'video':
      return path.endsWith('.csv') ? 'vídeo: linha do exercício no CSV de vídeos' : 'vídeo: refazer o catálogo (scripts/build-exercise-catalog.ts)'
    case 'validador':
      return `validador (${symbol ?? 'validator-prompt.md'}): atualizar no vault depois do merge`
    case 'n8n':
      return 'n8n: nome em inglês no CURATED_EN do ValidateCuratedList'
  }
}

/**
 * Checklist de cópias do gerador para as seções tocadas: uma linha por cópia (repo,
 * arquivo, símbolo, o que mudar). A fonte única entra quando o gerador tem (ou quando o
 * trabalho é consolidar). O validador mora no vault-nxt, fora dos worktrees: entra como
 * "atualizar no vault depois do merge" (`afterMerge`) e não bloqueia o rules-parity.
 */
export function copyChecklist(generatorId: string, opts: { mode: RulesWorkMode; sections?: RuleSection[]; changes?: RuleChange[]; hasSource: boolean }): CopyItem[] {
  const sections = opts.sections ?? (opts.changes ? sectionsOf(opts.changes) : null)
  const listChanges = !opts.changes || opts.changes.some((c) => c.kind === 'add' || c.kind === 'remove')
  return copiesOf(generatorId)
    .filter((c) => (c.copy === 'fonte-unica' ? opts.hasSource || opts.mode === 'consolidar' : true))
    .filter((c) => !sections || c.covers.some((s) => sections.includes(s)))
    .filter((c) => !((c.copy === 'video' || c.copy === 'n8n') && !listChanges))
    .map((c) => ({
      copy: c.copy,
      repo: c.repo,
      path: c.path,
      ...(c.symbol ? { symbol: c.symbol } : {}),
      what: whatOf(c.copy, c.path, c.symbol, opts.mode),
      ...(c.copy === 'validador' ? { afterMerge: true } : {}),
    }))
}

/** Prévia do change-set: resumo, cópias que serão tocadas, recusas e avisos. Não grava nada. */
export function previewChangeSet(rules: ProductRules, catalog: CatalogEntry[] | null, input: unknown, hasSource: boolean): ChangeSetPreview & { changes: RuleChange[] } {
  const v = validateChanges(rules, catalog, input)
  const list = Array.isArray(input) ? input : []
  const ok = new Map<number, RuleChange>()
  let k = 0
  list.forEach((_, i) => {
    if (!v.rejected.some((r) => r.index === i)) ok.set(i, v.changes[k++])
  })
  const summary = list.map((raw, i) => (ok.has(i) ? describeChange(ok.get(i)!) : describeRaw(raw)))
  const files = new Map<string, { repo: CopyItem['repo']; path: string; what: string }>()
  for (const c of v.changes.length ? copyChecklist(rules.generatorId, { mode: 'mudar', changes: v.changes, hasSource }) : []) {
    const key = `${c.repo}:${c.path}`
    const prev = files.get(key)
    files.set(key, prev ? { ...prev, what: prev.what.includes(c.what) ? prev.what : `${prev.what}; ${c.what}` } : { repo: c.repo, path: c.path, what: c.what })
  }
  const warnings = [...v.warnings]
  if (v.changes.some((c) => c.kind === 'remove')) warnings.push('exercício removido pode estar em variações de split: o trabalho escolhe o substituto do mesmo tier e grupo')
  if (!hasSource && v.changes.length) warnings.push('o gerador ainda não tem fonte única: a mudança vai direto nas cópias (o script é a referência)')
  return { summary, files: [...files.values()], rejected: v.rejected, warnings, live: false, changes: v.changes }
}

// --- consolidar e alinhar -----------------------------------------------------------

const SEAL_WORD = { ok: 'igual', diff: 'diferente', missing: 'ausente' } as const

/** "skill: diferente (rest 120–150s) — agents:…/parametros.md" de cada cópia fora. */
export function sealLines(seals: Seals): string[] {
  return Object.entries(seals)
    .filter(([, s]) => s && s.state !== 'ok')
    .map(([copy, s]) => `${copy}: ${SEAL_WORD[s!.state]}${s!.text ? ` (${s!.text})` : ''}${s!.ref ? ` — ${s!.ref}` : ''}`)
}

/** Uma regra da tela (linha com selos), pelo mesmo texto do botão "abrir trabalho para alinhar". */
export type RuleRow = { section: string; rule: string; value: string; seals: Seals; extraIn?: string[] }

const cellsText = (byTier: Record<string, { sets?: string; reps?: string; rir?: string }>) =>
  Object.entries(byTier)
    .map(([t, c]) => `${t}: ${[c.sets && `${c.sets} séries`, c.reps && `${c.reps} reps`, c.rir && `RIR ${c.rir}`].filter(Boolean).join(', ') || DASH}`)
    .join(' · ')

/** Todas as regras do gerador como linhas (para listar divergências e achar a regra a alinhar). */
export function ruleRows(r: GeneratorRules): RuleRow[] {
  const rows: RuleRow[] = []
  for (const t of r.tiers) rows.push({ section: 'Tiers', rule: `tier ${t.tier}`, value: [t.reps && `reps ${t.reps}`, t.rest && `descanso ${t.rest}`, t.cadence && `cadência ${t.cadence}`].filter(Boolean).join(', ') || DASH, seals: t.seals })
  for (const e of r.exercises) rows.push({ section: 'Exercícios', rule: e.name, value: `tier ${e.tier}${e.group ? `, ${e.group}` : ''}`, seals: e.seals, ...(e.extraIn ? { extraIn: e.extraIn } : {}) })
  for (const s of r.splits) rows.push({ section: 'Splits', rule: `split ${s.id}`, value: `${s.name} (${s.freq}x, ${s.days.length} dias)${s.outsideCurated.length ? ` · fora da lista curada: ${s.outsideCurated.join(', ')}` : ''}`, seals: s.seals })
  for (const w of r.periodization) rows.push({ section: 'Periodização', rule: `periodização S${w.week}`, value: cellsText(w.byTier), seals: w.seals })
  const k = r.constraints
  rows.push({ section: 'Restrições', rule: 'restrições', value: [k.weeks && `semanas: ${JSON.stringify(k.weeks)}`, k.daysPerWeek && `dias: ${k.daysPerWeek.join(', ')}`, k.durations && `durações: ${k.durations.join(', ')}`].filter(Boolean).join(' · ') || DASH, seals: k.seals })
  for (const x of r.injuryRules ?? []) rows.push({ section: 'Lesões', rule: `lesão ${x.region}: ${x.category}`, value: x.text, seals: x.seals, ...(x.extraIn ? { extraIn: x.extraIn } : {}) })
  for (const m of r.running?.methods ?? []) rows.push({ section: 'Métodos', rule: `método ${m.name}`, value: m.name, seals: m.seals })
  for (const t of r.running?.templates ?? []) rows.push({ section: 'Templates', rule: `template ${t.limitante} × ${t.objetivo}`, value: [t.p1, t.p2, t.p3].filter(Boolean).join(' / ') || DASH, seals: t.seals })
  return rows
}

const isOff = (row: RuleRow) => !!row.extraIn?.length || Object.values(row.seals).some((s) => s && s.state !== 'ok')

/** Cada divergência entre as cópias (consolidar): a regra, o valor de referência e cada cópia fora. */
export function divergencesOf(r: GeneratorRules): string[] {
  const out = ruleRows(r)
    .filter(isOff)
    .map((row) => {
      const copies = [...sealLines(row.seals), ...(row.extraIn ?? []).map((c) => `${c}: só existe nesta cópia`)]
      return `${row.section} · ${row.rule} — referência: ${row.value} | ${copies.join(' | ')}`
    })
  const names = [...new Set(r.outsideCurated.filter((x) => !x.where.endsWith(':lista curada')).map((x) => x.name))]
  if (names.length) out.push(`Fora da lista curada (nunca sinônimo): ${names.join(', ')}`)
  return out
}

/** A regra a alinhar, pelo texto do botão (ex.: "tier S", "Leg Press 45°", "periodização S2"). */
export function findRule(r: GeneratorRules, rule: string): RuleRow | null {
  const want = clean(rule)
  return ruleRows(r).find((row) => clean(row.rule) === want) ?? null
}

/** Seções do mapa de cópias para uma regra da tela. */
export function sectionOfRow(row: Pick<RuleRow, 'section'>): RuleSection[] {
  const map: Record<string, RuleSection[]> = {
    Tiers: ['tiers'],
    Exercícios: ['exercises'],
    Splits: ['splits'],
    Periodização: ['periodization'],
    Restrições: ['constraints'],
    Lesões: ['injury'],
    Métodos: ['running'],
    Templates: ['running'],
  }
  return map[row.section] ?? []
}

// --- diferença main × worktree --------------------------------------------------------

/** Diferença regra a regra entre a main (no ar) e o worktree do trabalho. — = não tem. */
export function diffRules(main: GeneratorRules, work: GeneratorRules): RuleDiffRow[] {
  const a = new Map(ruleRows(main).map((r) => [`${r.section}|${r.rule}`, r]))
  const b = new Map(ruleRows(work).map((r) => [`${r.section}|${r.rule}`, r]))
  const rows: RuleDiffRow[] = []
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key)
    const y = b.get(key)
    const mv = x?.value ?? DASH
    const wv = y?.value ?? DASH
    if (x && y && mv === wv) continue
    const [section, rule] = key.split('|')
    rows.push({ section, rule, main: x ? mv : DASH, work: y ? wv : DASH })
  }
  // células da periodização uma a uma (o valor da semana junta todas)
  const out: RuleDiffRow[] = []
  for (const row of rows) {
    if (row.section !== 'Periodização' || row.main === DASH || row.work === DASH) {
      out.push(row)
      continue
    }
    const week = Number(row.rule.replace(/\D/g, ''))
    const wm = main.periodization.find((w) => w.week === week)!
    const ww = work.periodization.find((w) => w.week === week)!
    for (const tier of new Set([...Object.keys(wm.byTier), ...Object.keys(ww.byTier)]))
      for (const f of FIELDS) {
        const m = wm.byTier[tier]?.[f]
        const w = ww.byTier[tier]?.[f]
        if ((m ?? '') !== (w ?? '')) out.push({ section: 'Periodização', rule: `S${week} · ${FIELD[f]} do tier ${tier}`, main: m || DASH, work: w || DASH })
      }
  }
  return out
}
