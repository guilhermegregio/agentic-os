// Regras de um gerador lidas da SKILL (`nxt-training-agents/skills/<gerador>/references/`).
//
// Falha alta: linha de tabela que não foi entendida vai para `unparsed`; nada é
// inventado. As colunas são achadas pelo cabeçalho (coluna extra é ignorada, coluna
// ausente deixa o campo ausente). Nomes de exercício ficam como escritos — só trim,
// espaço duplo e NFC. Se um nome está "fora da lista curada" é decisão da T03; sinônimo
// nunca é resolvido aqui.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Roots } from '../registry.js'
import { read } from '../source.js'
import { generator, type GeneratorSpec } from './generators.js'
import { cell, cleanName, col, ctxAt, headerKey, parseMarkdown, plain, slug, type MdDoc, type MdRow, type MdTable } from './markdown.js'
import type {
  InjuryMark,
  InjuryRule,
  InjuryStatus,
  PeriodCell,
  PeriodWeek,
  Phase,
  ProductRules,
  RuleExercise,
  RunningMethod,
  RunningTemplate,
  Split,
  TierRule,
  Unparsed,
} from './types.js'

/** Arquivos de `references/` já lidos: caminho relativo à skill → conteúdo. */
export type SkillFiles = Record<string, string>

const REF = 'references'
const compact = <T extends Record<string, unknown>>(o: T): T => {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]
  return o
}

class Ctx {
  sources: string[] = []
  unparsed: Unparsed[] = []
  constructor(readonly g: GeneratorSpec) {}
  path = (file: string) => `agents:skills/${this.g.skill}/${file}`
  src(file: string, part?: string) {
    const s = part ? `${this.path(file)}#${part}` : this.path(file)
    if (!this.sources.includes(s)) this.sources.push(s)
  }
  miss(file: string, text: string, line?: number) {
    this.unparsed.push(compact({ file: this.path(file), line, text }))
  }
  bad(file: string, row: MdRow, why: string) {
    this.miss(file, `${why}: ${row.raw}`, row.line)
  }
}

const doc = (files: SkillFiles, f: string): MdDoc | null => (files[f] === undefined ? null : parseMarkdown(files[f]))
const isExerciseTable = (t: MdTable) => col(t.headers, /^exercicio$/) >= 0 && col(t.headers, /^tier$/) >= 0

/** "F10" / "10" → 10; `null` se não for número. */
const factorOf = (s: string) => {
  const m = /^F?\s*(\d+(?:[.,]\d+)?)$/i.exec(plain(s))
  return m ? Number(m[1].replace(',', '.')) : null
}

/** Grupo da seção: o título H2 até o primeiro " — " (ex.: "PEITORAL — Peitoral Maior…" → "PEITORAL"). */
const groupOf = (t: MdTable) => {
  const h = ctxAt(t.context, 2)
  return h ? plain(h.split(/\s+[—–-]\s+/)[0]) : undefined
}

// ---------------------------------------------------------------------------
// Tier-list
// ---------------------------------------------------------------------------

function exercisesFrom(c: Ctx, files: SkillFiles, file: string): RuleExercise[] {
  const d = doc(files, file)
  if (!d) {
    c.miss(file, 'arquivo ausente: lista curada não extraída')
    return []
  }
  const out: RuleExercise[] = []
  for (const t of d.tables.filter(isExerciseTable)) {
    c.src(file)
    const h = t.headers
    const ix = {
      name: col(h, /^exercicio$/),
      tier: col(h, /^tier$/),
      type: col(h, /^tipo$/),
      equipment: col(h, /^equipamento$/),
      complexity: col(h, /^complexidade$/),
      pattern: col(h, /^padrao$/),
      factor: col(h, /^fator$/),
      obs: col(h, /^obs/),
    }
    for (const row of t.rows) {
      if (row.broken) {
        c.bad(file, row, `linha com ${row.cells.length} células, cabeçalho tem ${h.length}`)
        continue
      }
      const name = cell(row, ix.name)
      const tier = cell(row, ix.tier)
      if (!name || !tier) {
        c.bad(file, row, 'linha sem exercício ou tier')
        continue
      }
      const fRaw = cell(row, ix.factor)
      const factor = fRaw === undefined ? undefined : factorOf(fRaw)
      if (factor === null) c.bad(file, row, `fator "${fRaw}" não é número`)
      const n = cleanName(name)
      out.push(
        compact<RuleExercise>({
          id: slug(n),
          name: n,
          tier: plain(tier),
          type: cell(row, ix.type),
          group: groupOf(t),
          factor: factor ?? undefined,
          complexity: cell(row, ix.complexity),
          equipment: cell(row, ix.equipment),
          pattern: cell(row, ix.pattern),
          obs: cell(row, ix.obs),
        }),
      )
    }
  }
  if (!out.length) c.miss(file, 'nenhuma tabela "Exercício | Tier" encontrada: lista curada não extraída')
  return out
}

// ---------------------------------------------------------------------------
// Parâmetros por tier e durações
// ---------------------------------------------------------------------------

function tiersFrom(c: Ctx, files: SkillFiles, file: string): TierRule[] {
  const d = doc(files, file)
  if (!d) return []
  const t = d.tables.find((x) => /^tier/.test(headerKey(x.headers[0] ?? '')) && col(x.headers, /^reps/) >= 0)
  if (!t) return []
  c.src(file, ctxAt(t.context))
  const h = t.headers
  const ix = { reps: col(h, /^reps/), rest: col(h, /^descanso/), cadence: col(h, /^cadencia$/), role: col(h, /^funcao/) }
  const out: TierRule[] = []
  for (const row of t.rows) {
    if (row.broken) {
      c.bad(file, row, `linha com ${row.cells.length} células, cabeçalho tem ${h.length}`)
      continue
    }
    const label = plain(row.cells[0] ?? '')
    const tier = label.split(/\s+/)[0]
    if (!tier) {
      c.bad(file, row, 'linha sem tier')
      continue
    }
    out.push(
      compact<TierRule>({
        tier,
        label: label !== tier ? label : undefined,
        role: cell(row, ix.role) && plain(cell(row, ix.role)!),
        reps: cell(row, ix.reps) && plain(cell(row, ix.reps)!),
        rest: cell(row, ix.rest) && plain(cell(row, ix.rest)!),
        cadence: cell(row, ix.cadence) && plain(cell(row, ix.cadence)!),
      }),
    )
  }
  return out
}

/** Durações: tabela cuja 1ª coluna é "Tempo" com linhas "30 min". */
function durationsFrom(c: Ctx, files: SkillFiles, file: string): number[] | undefined {
  const t = doc(files, file)?.tables.find((x) => headerKey(x.headers[0] ?? '') === 'tempo')
  if (!t) return undefined
  const out: number[] = []
  for (const row of t.rows) {
    const m = /^(\d+)\s*min$/i.exec(plain(row.cells[0] ?? ''))
    if (m) out.push(Number(m[1]))
    else c.bad(file, row, 'tempo de sessão não reconhecido')
  }
  if (!out.length) return undefined
  c.src(file, ctxAt(t.context))
  return [...new Set(out)].sort((a, b) => a - b)
}

// ---------------------------------------------------------------------------
// Periodização
// ---------------------------------------------------------------------------

/** "**Piso** (S=8, A=10, B=12)" → { S: '8', A: '10', B: '12' }; `null` se não houver pares. */
export function tierPairs(s: string): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const m of plain(s).matchAll(/\b([A-Z]{1,3})\s*=\s*([\d]+(?:\s*[–-]\s*\d+)?)/g)) out[m[1]] = m[2].replace(/\s+/g, '')
  return Object.keys(out).length ? out : null
}

const stripRir = (s: string) => plain(s).replace(/^RIR\s*/i, '')

function periodizationFrom(c: Ctx, files: SkillFiles, file: string): { phases: Phase[]; weeks: PeriodWeek[] } {
  const phases: Phase[] = []
  const weeks: PeriodWeek[] = []
  const d = doc(files, file)
  if (!d) {
    c.miss(file, 'arquivo ausente: periodização não extraída')
    return { phases, weeks }
  }
  const t = d.tables.find((x) => col(x.headers, /^semana$/) >= 0 && col(x.headers, /^fase$/) >= 0)
  if (!t) {
    c.miss(file, 'nenhuma tabela "Semana | Fase" encontrada: periodização não extraída')
    return { phases, weeks }
  }
  c.src(file, ctxAt(t.context))
  const h = t.headers
  const ix = { week: col(h, /^semana$/), phase: col(h, /^fase$/), volume: col(h, /^volume/), reps: col(h, /^reps/), rir: col(h, /^rir( alvo)?$/), sets: col(h, /^series/) }
  const rirByTier = h.map((x, i) => [/^rir ([a-z]{1,3})$/.exec(headerKey(x))?.[1]?.toUpperCase(), i] as const).filter((x): x is [string, number] => !!x[0])
  for (const row of t.rows) {
    if (row.broken) {
      c.bad(file, row, `linha com ${row.cells.length} células, cabeçalho tem ${h.length}`)
      continue
    }
    const wm = /(\d+)/.exec(plain(cell(row, ix.week) ?? ''))
    const name = cell(row, ix.phase) && plain(cell(row, ix.phase)!)
    if (!wm || !name) {
      c.bad(file, row, 'semana ou fase não reconhecida')
      continue
    }
    const id = slug(name)
    if (!phases.some((p) => p.id === id)) phases.push({ id, name, deload: /deload/i.test(name) })
    const byTier: Record<string, PeriodCell> = {}
    const put = (tier: string, k: keyof PeriodCell, v: string) => ((byTier[tier] ??= {})[k] = v)
    const repsCell = cell(row, ix.reps)
    const reps = repsCell ? tierPairs(repsCell) : null
    if (repsCell && !reps) c.bad(file, row, `reps "${repsCell}" sem valores por tier`)
    for (const [tier, v] of Object.entries(reps ?? {})) put(tier, 'reps', v)
    const setsCell = cell(row, ix.sets)
    const sets = setsCell ? tierPairs(setsCell) : null
    if (setsCell && !sets) c.bad(file, row, `séries "${setsCell}" sem valores por tier`)
    for (const [tier, v] of Object.entries(sets ?? {})) put(tier, 'sets', v)
    for (const [tier, i] of rirByTier) {
      const v = cell(row, i)
      if (v) put(tier, 'rir', stripRir(v))
    }
    const rir = cell(row, ix.rir)
    if (rir && !rirByTier.length) {
      // RIR único da semana vale para os tiers que a linha declara
      const tiers = Object.keys(byTier)
      if (!tiers.length) c.bad(file, row, `RIR "${rir}" sem tiers declarados na linha`)
      for (const tier of tiers) put(tier, 'rir', stripRir(rir))
    }
    weeks.push(compact<PeriodWeek>({ week: Number(wm[1]), phaseId: id, volume: cell(row, ix.volume) && plain(cell(row, ix.volume)!), byTier }))
  }
  return { phases, weeks }
}

// ---------------------------------------------------------------------------
// Splits
// ---------------------------------------------------------------------------

const VARIATION = /^Varia[çc][ãa]o\s+(\d+)\s*[—–-]\s*(.*)$/i
const ARCH = /\[arqu[eé]tipo:\s*([^\]]+)\]/i

/** Célula de bi-set "Bi-Set Antagonista: A + B" → ["A", "B"]; nome simples → [nome]. */
export function splitCellNames(s: string): string[] {
  const m = /^bi-?set[^:]*:\s*(.+)$/i.exec(cleanName(s))
  return (m ? m[1].split(/\s+\+\s+/) : [s]).map(cleanName).filter(Boolean)
}

function splitsFrom(c: Ctx, files: SkillFiles): Split[] {
  const out: Split[] = []
  const names = Object.keys(files)
    .map((f) => [f, /\/splits-(\d+)x\.md$/.exec(f)?.[1]] as const)
    .filter((x): x is [string, string] => !!x[1])
    .sort((a, b) => Number(a[1]) - Number(b[1]))
  for (const [file, n] of names) {
    const freq = Number(n)
    const d = doc(files, file)!
    const lines = files[file].split(/\r?\n/)
    c.src(file)
    // Cada "## Variação N — nome" vira um split; o arquétipo pode estar no título ou no texto da seção.
    const vars: { split: Split; line: number; heading: string }[] = []
    d.headings.forEach((h, i) => {
      const vm = h.level === 2 ? VARIATION.exec(h.text) : null
      if (!vm) return
      const end = d.headings.slice(i + 1).find((x) => x.level <= 2)?.line ?? lines.length + 1
      const arch = ARCH.exec(lines.slice(h.line - 1, end - 1).join('\n'))?.[1]?.trim()
      const split = compact<Split>({ id: `${freq}x-v${vm[1]}`, freq, name: plain(vm[2].replace(/`?\[arqu[eé]tipo:[^\]]*\]`?/i, '')), archetype: arch, days: [] })
      vars.push({ split, line: h.line, heading: h.text })
      out.push(split)
    })
    for (const t of d.tables) {
      const ix = col(t.headers, /^exercicio$/)
      if (ix < 0) continue
      const v = [...vars].reverse().find((x) => x.line < t.line)
      if (!v || ctxAt(t.context, 2) !== v.heading) {
        for (const row of t.rows) c.bad(file, row, 'tabela de exercícios fora de uma "## Variação N"')
        continue
      }
      const label = plain(ctxAt(t.context, 3) ?? `Dia ${v.split.days.length + 1}`)
      let day = v.split.days.find((x) => x.label === label)
      if (!day) v.split.days.push((day = { label, exercises: [] }))
      for (const row of t.rows) {
        const name = cell(row, ix)
        if (row.broken || !name) {
          c.bad(file, row, row.broken ? `linha com ${row.cells.length} células, cabeçalho tem ${t.headers.length}` : 'linha sem exercício')
          continue
        }
        day.exercises.push(...splitCellNames(name))
      }
    }
    for (const v of vars) if (!v.split.days.length) c.miss(file, `"${plain(v.heading)}" descrita só em texto livre: dias não extraídos`, v.line)
    if (!vars.length) c.miss(file, 'nenhuma "## Variação N": split não extraído')
  }
  return out
}

// ---------------------------------------------------------------------------
// Lesão
// ---------------------------------------------------------------------------

const STATUS: [RegExp, InjuryStatus][] = [
  [/^✅/u, 'livre'],
  [/^⚠/u, 'adaptar'],
  [/^🚫/u, 'bloqueado'],
]

/** Regiões declaradas em `regras-por-regiao.md`: títulos H2 com ícone ("🦵 JOELHO / TORNOZELO" → "joelho"). */
function regionNames(d: MdDoc | null): string[] {
  const out: string[] = []
  for (const h of d?.headings ?? []) {
    if (h.level !== 2 || /^[\p{L}\p{N}]/u.test(h.text.trim())) continue
    const r = regionName(h.text)
    if (r && !out.includes(r)) out.push(r)
  }
  return out
}

const regionName = (s: string) =>
  plain(s)
    .replace(/[^\p{L}\s/]/gu, '')
    .trim()
    .split(/[\s/]+/)[0]
    ?.toLowerCase() ?? ''

/**
 * Letra da coluna → região. Usa a legenda "Símbolo | Região" quando existe; senão a
 * única região declarada que começa com a letra; senão a própria letra.
 */
function regionOfLetter(d: MdDoc, names: string[]): (letter: string) => string {
  const legend: Record<string, string> = {}
  const t = d.tables.find((x) => col(x.headers, /^simbolo$/) >= 0 && col(x.headers, /^regiao$/) >= 0)
  if (t) {
    const si = col(t.headers, /^simbolo$/)
    const ri = col(t.headers, /^regiao$/)
    for (const row of t.rows) {
      const letter = headerKey(cell(row, si) ?? '')
      const region = cell(row, ri)
      if (letter && region) legend[letter] = regionName(region)
    }
  }
  return (l) => {
    if (legend[l]) return legend[l]
    const m = names.filter((n) => n.startsWith(l))
    return m.length === 1 ? m[0] : l
  }
}

/** "⚠ Amp. reduzida" / "🚫 → Substituto" → status + nota/substituto; `null` se não começar por status. */
export function injuryMark(statusCell: string | undefined, extraCell?: string): InjuryMark | null {
  const s = (statusCell ?? '').trim()
  const status = STATUS.find(([re]) => re.test(s))?.[1]
  if (!status) return null
  const rest = plain([s.replace(/^(✅|⚠️?|🚫)\s*/u, ''), extraCell ?? ''].filter((x) => x.trim()).join(' '))
  const sub = /^→\s*(.+)$/.exec(rest)?.[1]
  return compact<InjuryMark>({ status, substitute: sub ? cleanName(sub) : undefined, note: rest && !sub ? rest : undefined })
}

function injuryFrom(c: Ctx, files: SkillFiles, exercises: RuleExercise[], file: string, names: string[]) {
  const d = doc(files, file)
  if (!d) {
    c.miss(file, 'arquivo ausente: status por região não extraído')
    return
  }
  const regionOf = regionOfLetter(d, names)
  for (const t of d.tables.filter(isExerciseTable)) {
    c.src(file)
    const keys = t.headers.map(headerKey)
    // Formato 1: "J St." + "J Adap/Sub" separados. Formato 2: uma coluna por região ("J" ou "O Adap./Sub.") com status e nota juntos.
    const cols: { region: string; st: number; ad: number }[] = []
    keys.forEach((k, i) => {
      const m = /^([a-z])(?:\s+(st\.?|adap.*))?$/.exec(k)
      if (!m) return
      const [, letter, kind] = m
      const hasSt = keys.some((x) => new RegExp(`^${letter} st\\.?$`).test(x))
      if (hasSt && kind?.startsWith('adap')) return
      cols.push({ region: regionOf(letter), st: i, ad: hasSt ? keys.findIndex((x) => new RegExp(`^${letter} adap`).test(x)) : -1 })
    })
    if (!cols.length) {
      for (const row of t.rows) c.bad(file, row, 'tabela sem colunas de região')
      continue
    }
    const ni = col(t.headers, /^exercicio$/)
    for (const row of t.rows) {
      if (row.broken) {
        c.bad(file, row, `linha com ${row.cells.length} células, cabeçalho tem ${t.headers.length}`)
        continue
      }
      const name = cleanName(cell(row, ni) ?? '')
      const ex = exercises.find((e) => e.name === name)
      if (!ex) {
        c.bad(file, row, `"${name}" sem exercício de mesmo nome exato na tier-list.md: status por região não associado`)
        continue
      }
      for (const r of cols) {
        const mark = injuryMark(cell(row, r.st), cell(row, r.ad))
        if (!mark) {
          c.bad(file, row, `status "${cell(row, r.st) ?? ''}" da região ${r.region} não reconhecido`)
          continue
        }
        ex.injury = { ...ex.injury, [r.region]: mark }
      }
    }
  }
}

function injuryRulesFrom(c: Ctx, files: SkillFiles, file: string, d: MdDoc | null, names: string[]): InjuryRule[] {
  if (!d) {
    c.miss(file, 'arquivo ausente: regras por região não extraídas')
    return []
  }
  c.src(file)
  const known = (s: string | undefined) => {
    const r = s ? regionName(s) : ''
    return names.includes(r) ? r : null
  }
  const out: InjuryRule[] = []
  for (const b of d.bullets) {
    const h2 = ctxAt(b.context, 2)
    const region = h2 && !/^[\p{L}\p{N}]/u.test(h2.trim()) ? known(h2) : null
    if (region) out.push({ region, category: plain(ctxAt(b.context, 3) ?? h2!), text: plain(b.text) })
  }
  // Tabelas por região ("Tabela de reabilitadores obrigatórios"…): categoria = título.
  for (const t of d.tables) {
    const ri = col(t.headers, /^regiao$/)
    // "Categoria | Regras" dentro da seção da região (intermediário/avançado-lesão)
    const ci = col(t.headers, /^categoria$/)
    const ti = col(t.headers, /^regras?$/)
    const h2 = ctxAt(t.context, 2)
    const sectionRegion = h2 && !/^[\p{L}\p{N}]/u.test(h2.trim()) ? known(h2) : null
    if (ri < 0 && ci >= 0 && ti >= 0 && sectionRegion) {
      for (const row of t.rows) {
        const category = cell(row, ci)
        const text = cell(row, ti)
        if (row.broken || !category || !text) {
          c.bad(file, row, row.broken ? `linha com ${row.cells.length} células, cabeçalho tem ${t.headers.length}` : 'linha sem categoria ou regra')
          continue
        }
        out.push({ region: sectionRegion, category: plain(category), text: plain(text) })
      }
      continue
    }
    if (ri < 0) continue
    const category = plain(ctxAt(t.context) ?? 'tabela')
    for (const row of t.rows) {
      const region = known(cell(row, ri))
      if (row.broken || !region) {
        c.bad(file, row, row.broken ? `linha com ${row.cells.length} células, cabeçalho tem ${t.headers.length}` : 'região não reconhecida')
        continue
      }
      const text = t.headers
        .map((hd, i) => (i === ri || !cell(row, i) ? null : `${plain(hd)}: ${plain(cell(row, i)!)}`))
        .filter(Boolean)
        .join(' · ')
      out.push({ region, category, text })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Corrida
// ---------------------------------------------------------------------------

function runningFrom(c: Ctx, files: SkillFiles, r: ProductRules) {
  const methods: RunningMethod[] = []
  const mf = `${REF}/metodos.md`
  const md = doc(files, mf)
  const mt = md?.tables.find((t) => col(t.headers, /^metodo$/) >= 0)
  if (!mt) c.miss(mf, 'tabela de métodos não encontrada')
  else {
    c.src(mf)
    const ni = col(mt.headers, /^metodo$/)
    for (const row of mt.rows) {
      const name = cell(row, ni)
      if (row.broken || !name) {
        c.bad(mf, row, row.broken ? `linha com ${row.cells.length} células, cabeçalho tem ${mt.headers.length}` : 'linha sem método')
        continue
      }
      const m: RunningMethod = { name: plain(name) }
      mt.headers.forEach((hd, i) => {
        const v = cell(row, i)
        if (i !== ni && v && headerKey(hd) !== '#') m[headerKey(hd)] = plain(v)
      })
      methods.push(m)
    }
  }

  const templates: RunningTemplate[] = []
  const DAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']
  for (const f of Object.keys(files).filter((x) => /\/templates-[^/]+\.md$/.test(x)).sort()) {
    const limitante = /templates-([^/]+)\.md$/.exec(f)![1]
    const d = doc(files, f)!
    for (const t of d.tables) {
      const fi = col(t.headers, /^freq/)
      if (fi < 0) continue
      c.src(f)
      const dayIx = DAYS.map((x) => col(t.headers, new RegExp(`^${x}`)))
      if (dayIx.some((i) => i < 0)) {
        for (const row of t.rows) c.bad(f, row, 'tabela de template sem as 7 colunas Seg..Dom')
        continue
      }
      const ki = col(t.headers, /^km/)
      const tpl: RunningTemplate = { limitante, objetivo: plain(ctxAt(t.context, 2) ?? ctxAt(t.context) ?? ''), grids: {} }
      for (const row of t.rows) {
        const fm = /(\d+)/.exec(cell(row, fi) ?? '')
        if (row.broken || !fm) {
          c.bad(f, row, row.broken ? `linha com ${row.cells.length} células, cabeçalho tem ${t.headers.length}` : 'frequência não reconhecida')
          continue
        }
        tpl.grids[fm[1]] = dayIx.map((i) => plain(row.cells[i] ?? ''))
        const km = cell(row, ki)
        if (km) (tpl.kmRange ??= {})[fm[1]] = plain(km)
      }
      templates.push(tpl)
    }
  }
  r.running = { methods, templates }

  // Fases: tabela "Fase | Volume…" da periodização
  const pf = `${REF}/periodizacao.md`
  const pt = doc(files, pf)?.tables.find((t) => headerKey(t.headers[0] ?? '') === 'fase')
  if (!pt) c.miss(pf, 'tabela de fases não encontrada')
  else {
    c.src(pf, ctxAt(pt.context))
    for (const row of pt.rows) {
      const name = cell(row, 0) && plain(cell(row, 0)!)
      if (row.broken || !name) {
        c.bad(pf, row, 'fase não reconhecida')
        continue
      }
      if (!r.phases.some((p) => p.id === slug(name))) r.phases.push({ id: slug(name), name, deload: /deload/i.test(name) })
    }
  }
  // As semanas dependem do modo e da data da prova.
  if (/data da prova|com data|regressiva/i.test(files[pf] ?? '')) r.constraints.weeks = { kind: 'race' }
  else c.miss(pf, 'semanas por data da prova não declaradas')
}

// ---------------------------------------------------------------------------

/** Normaliza os arquivos de `references/` de uma skill em `ProductRules`. */
export function skillRules(g: GeneratorSpec, files: SkillFiles): ProductRules {
  const c = new Ctx(g)
  const r: ProductRules = {
    generatorId: g.id,
    product: g.product,
    kind: g.kind,
    origin: 'skill',
    sources: c.sources,
    tiers: [],
    exercises: [],
    splits: [],
    phases: [],
    periodization: [],
    constraints: {},
    unparsed: c.unparsed,
  }
  if (g.product === 'running') {
    runningFrom(c, files, r)
    return r
  }
  r.exercises = exercisesFrom(c, files, `${REF}/tier-list.md`)
  r.tiers = tiersFrom(c, files, `${REF}/parametros.md`)
  const p = periodizationFrom(c, files, `${REF}/periodizacao.md`)
  r.phases = p.phases
  r.periodization = p.weeks
  if (p.weeks.length) r.constraints.weeks = { kind: 'fixed', n: p.weeks.length }
  r.splits = splitsFrom(c, files)
  const freqs = [...new Set(r.splits.map((s) => s.freq))]
  if (freqs.length) r.constraints.daysPerWeek = freqs
  const durations = durationsFrom(c, files, `${REF}/parametros.md`)
  if (durations) r.constraints.durations = durations
  if (g.kind === 'lesao') {
    const rf = `${REF}/regras-por-regiao.md`
    const rd = doc(files, rf)
    const names = regionNames(rd)
    injuryFrom(c, files, r.exercises, `${REF}/tier-list-substituicoes.md`, names)
    r.injuryRules = injuryRulesFrom(c, files, rf, rd, names)
  }
  return r
}

/** Lê `references/*.md` da skill do gerador. */
export async function readSkillFiles(agentsRoot: string, skill: string): Promise<SkillFiles> {
  const dir = join('skills', skill, REF)
  let names: string[] = []
  try {
    names = (await readdir(join(agentsRoot, dir))).filter((f) => f.endsWith('.md')).sort()
  } catch {
    return {}
  }
  const out: SkillFiles = {}
  for (const n of names) {
    const txt = await read(agentsRoot, join(dir, n))
    if (txt !== null) out[`${REF}/${n}`] = txt
  }
  return out
}

/** Regras do gerador lidas da skill dele (`roots.agents`); `null` = gerador sem skill. */
export async function rulesFromSkill(roots: Roots, generatorId: string): Promise<ProductRules | null> {
  const g = generator(generatorId)
  if (!g.skill) return null
  const files = await readSkillFiles(roots.agents, g.skill)
  if (!Object.keys(files).length) throw new Error(`skill ${g.skill} sem references/ em ${roots.agents}`)
  return skillRules(g, files)
}
