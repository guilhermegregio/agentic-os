// Catálogo de perguntas por produto e o pareamento em cada lugar: anamnese (o que o
// aluno responde), preferências (o que ele consegue alterar), resumo do plano, Mastra
// (o zod que valida) e gerador (se a resposta muda o treino). Funciona para qualquer
// raiz — main ou worktree —, então a API compara a versão no ar com a de um trabalho.
import { snapshot as takeSnapshot, type PrefItem, type Snapshot, type ZodDesc } from './extract.js'
import { APP, KIND_OVERRIDES, PRODUCTS, SECTIONS } from './products.js'
import type { Roots } from './registry.js'
import { blockAt, constInit, fnBody, read, stringMap2 } from './source.js'
import type { ProductId, Question, QuestionKind, QuestionOption, SurfaceCell } from './types.js'

/** Pergunta como o formulário a declara: chave em `answers`, texto, tipo e opções. */
export interface FormQuestion {
  key: string
  title: string
  kind: QuestionKind
  options: QuestionOption[]
}

type RawOption = { id?: unknown; label?: unknown; description?: unknown }
const toOption = (o: RawOption | string): QuestionOption =>
  typeof o === 'string'
    ? { value: o, label: o }
    : { value: String(o.id), label: String(o.label ?? o.id), ...(typeof o.description === 'string' ? { description: o.description } : {}) }

function optionsFrom(v: unknown): QuestionOption[] {
  if (Array.isArray(v)) return v.map((o) => toOption(o as RawOption | string))
  // `RUNNING_TESTS`: { mile: { name }, cooper: { name } }
  if (v && typeof v === 'object') return Object.entries(v as Record<string, { name?: string }>).map(([id, o]) => ({ value: id, label: o?.name ?? id }))
  return []
}

/** Tipo do passo pelo componente que ele renderiza (a multi vence; data só se nada mais). */
function kindOf(text: string): QuestionKind {
  if (/MultiOptionList|WeekDaySelector/.test(text)) return 'multi'
  if (/OptionList|singleChoiceStep/.test(text)) return 'single'
  if (/type="date"/.test(text)) return 'date'
  return 'single'
}

/** Primeiro `id: "x"` + `title: "y"` de um trecho (definição de passo). */
const idTitle = (text: string) => {
  const id = /\bid:\s*["']([\w-]+)["']/.exec(text)?.[1]
  const title = /\btitle:\s*["']([^"']*)["']/.exec(text)?.[1]
  return id ? { id, title: title ?? id } : null
}

/**
 * Passos do `StudentAnamneseForm` na ordem: `singleChoiceStep("chave", "texto", …)`,
 * objetos `{ id, title, … }` e referências a passos definidos fora (`weeklyDaysStep(…)`,
 * `availableDaysStep`). O passo de resumo fica de fora.
 */
export function parseStudentSteps(src: string, stepsFn: string): { key: string; title: string; kind: QuestionKind }[] {
  const fn = fnBody(src, stepsFn)
  if (!fn) return []
  const body = fn.body
  const re = /singleChoiceStep\(\s*["']([\w-]+)["']\s*,\s*["']([^"']*)["']|\{\s*id:\s*["']([\w-]+)["']|\b(\w+Step)\b/g
  const hits: { at: number; key?: string; title?: string; ref?: string; inline?: boolean }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(body))) {
    if (m[1]) hits.push({ at: m.index, key: m[1], title: m[2] })
    else if (m[3]) {
      const end = blockAt(body, m.index, '{')
      const def = end ? idTitle(end) : null
      if (def) hits.push({ at: m.index, key: def.id, title: def.title, inline: true })
      if (end) re.lastIndex = m.index + end.length
    } else if (m[4] && m[4] !== stepsFn) hits.push({ at: m.index, ref: m[4] })
  }
  const out: { key: string; title: string; kind: QuestionKind }[] = []
  hits.forEach((h, i) => {
    const seg = body.slice(h.at, hits[i + 1]?.at ?? body.length)
    if (h.key && !h.inline) out.push({ key: h.key, title: h.title!, kind: 'single' })
    else if (h.key) out.push({ key: h.key, title: h.title!, kind: kindOf(seg) })
    else if (h.ref) {
      const def = fnBody(src, h.ref)?.body ?? constInit(src, h.ref)
      const it = def ? idTitle(def) : null
      if (it && it.id !== 'summary') out.push({ key: it.id, title: it.title, kind: kindOf(def!) })
    }
  })
  return out.filter((q, i, all) => all.findIndex((x) => x.key === q.key) === i)
}

/** Passos de um array de objetos `{ id, title, … }` (o `RunningAnamneseForm`). */
export function parseStepArray(src: string, constName: string): { id: string; title: string; text: string }[] {
  const arr = constInit(src, constName)
  if (!arr) return []
  const out: { id: string; title: string; text: string }[] = []
  let i = arr.indexOf('{')
  while (i >= 0) {
    const obj = blockAt(arr, i, '{')
    if (!obj) break
    const it = idTitle(obj)
    if (it) out.push({ ...it, text: obj })
    i = arr.indexOf('{', i + obj.length)
  }
  return out
}

/** Perguntas da anamnese do produto, com as opções extraídas do anamnese-core. */
export async function formQuestions(product: ProductId, root: string, exports: Record<string, unknown>): Promise<FormQuestion[]> {
  const spec = PRODUCTS[product].anamnese
  if (spec.form === 'student') {
    const src = (await read(root, APP.studentForm)) ?? ''
    const catalog = (exports[spec.catalog] ?? {}) as Record<string, unknown>
    const steps = parseStudentSteps(src, spec.stepsFn)
    // chave que está no catálogo mas não virou passo também é pergunta (e aparece)
    for (const k of Object.keys(catalog)) if (!steps.some((s) => s.key === k)) steps.push({ key: k, title: k, kind: 'single' })
    return steps.map((s) => ({ key: s.key, title: s.title, kind: KIND_OVERRIDES[s.key] ?? s.kind, options: optionsFrom(catalog[s.key]) }))
  }
  const src = (await read(root, APP.runningForm)) ?? ''
  const out: FormQuestion[] = []
  for (const step of parseStepArray(src, spec.stepsConst)) {
    const key = spec.stepKey[step.id] ?? step.id
    out.push({ key, title: step.title, kind: KIND_OVERRIDES[key] ?? 'single', options: optionsFrom(exports[spec.optionExports[key]]) })
    for (const n of spec.nested.filter((x) => x.after === step.id)) out.push({ key: n.key, title: n.title, kind: n.kind, options: [] })
  }
  return out
}

// --- lugares ---------------------------------------------------------------------------

const values = (o: { value: string }[]) => o.map((x) => x.value)
const listDiff = (want: string[], got: string[]) => ({ missing: want.filter((v) => !got.includes(v)), extra: got.filter((v) => !want.includes(v)) })
const fmtList = (xs: string[]) => xs.join(', ')

/** Uma linha do resumo do plano: rótulo, chaves de `answers` lidas e como o valor é formatado. */
export interface SummaryRow {
  label: string
  keys: string[]
  /** `prefs`: label do catálogo de preferências; `labels`: mapa local; `direct`: número/dias formatados. */
  via: { kind: 'prefs'; catalog: string } | { kind: 'labels'; map: Record<string, string> } | { kind: 'direct' }
}

/**
 * Linhas do `*Summary` de `plan/[productSlug]/page.tsx`: `fmt("chave", …)` formata pelo
 * catálogo que `getPreferenceById(id)` resolve (sem modalidade → o default do
 * `catalogForModality`), `pick("chave")` por um mapa `*_LABELS`, e `Number(answers.x)` /
 * `formatTrainingDays(answers.a, answers.b)` direto.
 */
export function parseSummary(pageSrc: string, fn: string, prefsSrc: string, ownCatalog: string): SummaryRow[] {
  const body = fnBody(pageSrc, fn)?.body
  if (!body) return []
  // `getPreferenceById(id)` sem modalidade cai no último ramo do `catalogForModality`
  const fallback = /:\s*([A-Z_]+_CATALOG)\s*;/.exec(fnBody(prefsSrc, 'catalogForModality')?.body ?? '')?.[1] ?? 'PREFERENCES_CATALOG'
  const getter = /getPreferenceById\(([^)]*)\)/.exec(body)?.[1]
  const fmtCatalog = getter && getter.split(',').length > 1 ? ownCatalog : fallback
  const pickMap = /(\w+_LABELS)\[field\]/.exec(body)?.[1]
  const labels = pickMap ? stringMap2(constInit(pageSrc, pickMap) ?? '{}') : {}
  const numVars = new Map([...body.matchAll(/const\s+(\w+)\s*=\s*Number\(answers\.(\w+)\)/g)].map((m) => [m[1], m[2]]))

  const rows: SummaryRow[] = []
  const marks = [...body.matchAll(/label:\s*["']([^"']+)["']/g)]
  marks.forEach((m, i) => {
    const seg = body.slice(m.index, marks[i + 1]?.index ?? body.length)
    const fmt = /\bfmt\(\s*["'](\w+)["']/.exec(seg)
    const pick = /\bpick\(\s*["'](\w+)["']/.exec(seg)
    if (fmt) return rows.push({ label: m[1], keys: [fmt[1]], via: { kind: 'prefs', catalog: fmtCatalog } })
    if (pick) return rows.push({ label: m[1], keys: [pick[1]], via: { kind: 'labels', map: labels[pick[1]] ?? {} } })
    const keys = [...seg.matchAll(/answers\.(\w+)/g)].map((x) => x[1])
    for (const [v, k] of numVars) if (new RegExp(`\\b${v}\\b`).test(seg)) keys.push(k)
    if (keys.length) rows.push({ label: m[1], keys: [...new Set(keys)], via: { kind: 'direct' } })
  })
  return rows
}

/** `answersKey` → chave de `opts` que o builder do plan-core usa como lista de opções. */
export function builderOptionKeys(coreSrc: string, builder: string): Record<string, string> {
  const body = fnBody(coreSrc, builder)?.body ?? ''
  const out: Record<string, string> = {}
  const marks = [...body.matchAll(/answersKey:\s*["'](\w+)["']/g)]
  marks.forEach((m, i) => {
    const seg = body.slice(m.index, marks[i + 1]?.index ?? body.length)
    const opt = /options:\s*opts\.(\w+)/.exec(seg)
    if (opt) out[m[1]] = opt[1]
  })
  return out
}

/** Valores que um campo zod aceita, quando é uma lista fechada; `free` para string; `null` se não dá para listar. */
export function zodValues(d: ZodDesc): string[] | 'free' | 'boolean' | null {
  switch (d.type) {
    case 'enum':
      return d.values ?? []
    case 'array':
      return d.element ? zodValues(d.element) : null
    case 'literal':
      return [String(d.value)]
    case 'union': {
      const parts = (d.options ?? []).map(zodValues)
      return parts.every(Array.isArray) ? (parts as string[][]).flat() : null
    }
    case 'number':
      if (d.min != null && d.max != null && d.max - d.min <= 60) return Array.from({ length: d.max - d.min + 1 }, (_, i) => String(d.min! + i))
      return null
    case 'string':
    case 'any':
      return 'free'
    case 'boolean':
      return 'boolean'
    default:
      return null
  }
}

/** Chaves de `answers` lidas pelo tradutor anamnese → gerador. */
export function mapperKeys(src: string, fn?: string): Set<string> {
  if (fn) {
    const f = fnBody(src, fn)
    const param = f?.params.split(/[,:]/)[0].trim()
    if (!f || !param) return new Set()
    return new Set([...f.body.matchAll(new RegExp(`\\b${param}\\.(\\w+)`, 'g'))].map((m) => m[1]))
  }
  // sem função: acessos a `inputData.anamnese.x` e a aliases `const a = inputData.anamnese`
  const aliases = [...src.matchAll(/const\s+(\w+)\s*=\s*inputData\.anamnese\s*;/g)].map((m) => m[1])
  const keys = [...src.matchAll(/inputData\.anamnese\.(\w+)/g)].map((m) => m[1])
  for (const a of aliases) keys.push(...[...src.matchAll(new RegExp(`\\b${a}\\.(\\w+)`, 'g'))].map((m) => m[1]))
  return new Set(keys)
}

/** Valores comparados com `<param>.<campo> === '<v>'` no tradutor (ex.: lesão ativa ou curada). */
function comparedValues(src: string, fn: string | undefined, field: string): Set<string> {
  const text = fn ? (fnBody(src, fn)?.body ?? '') : src
  return new Set([...text.matchAll(new RegExp(`\\.${field}\\s*===\\s*['"]([^'"]+)['"]`, 'g'))].map((m) => m[1]))
}

const KIND_TEXT: Record<QuestionKind, string> = { date: 'Data', number: 'Número', boolean: 'Sim / Não', single: 'Escolha', multi: 'Várias' }

export interface QuestionsOptions {
  /** Extração já feita (uma rodada de drift reaproveita entre produtos). */
  snapshot?: Snapshot
}

/** Perguntas do produto em `roots` com o estado de cada lugar. */
export async function questions(product: ProductId, roots: Roots, opts: QuestionsOptions = {}): Promise<Question[]> {
  const spec = PRODUCTS[product]
  const snap = opts.snapshot ?? (await takeSnapshot(roots))
  if (snap.app.errors.length) throw new Error(`anamnese/preferências: ${snap.app.errors.join('; ')}`)
  const schema = snap.mastra.schemas[spec.mastra.schema]
  if (!schema?.shape) throw new Error(`Mastra: ${spec.mastra.schema} não lido (${snap.mastra.errors.join('; ') || 'sem shape'})`)

  const [form, pageSrc, prefsSrc, mapperSrc, ...coreSrcs] = await Promise.all([
    formQuestions(product, roots.app, snap.app.exports),
    read(roots.app, APP.planPage),
    read(roots.app, APP.prefsWhiteLabel),
    read(roots.mastra, spec.mastra.mapperFile),
    ...APP.prefsCore.map((f) => read(roots.app, f)),
  ])
  const prefs: PrefItem[] = snap.app.catalogs[spec.prefsCatalog] ?? []
  const decl = snap.app.decls[spec.prefsCatalog]
  const optKeys = decl ? builderOptionKeys(coreSrcs.join('\n'), decl.builder) : {}
  const summary = parseSummary(pageSrc ?? '', spec.summaryFn, prefsSrc ?? '', spec.prefsCatalog)
  const used = mapperKeys(mapperSrc ?? '', spec.mastra.mapperFn)

  const refs = {
    anamnese: spec.anamnese.form === 'student' ? `anamnese-core · ${spec.anamnese.catalog}` : 'anamnese-core · running-anamnese.ts',
    prefs: `white-label · ${spec.prefsCatalog}`,
    resumo: `white-label · plan/[productSlug]/page.tsx ${spec.summaryFn}`,
    mastra: `nxtapp-vps · ${spec.mastra.schemaFile.replace('apps/nxt-agents/src/', '')} ${spec.mastra.schema}`,
  }

  return form.map((q) => {
    const want = values(q.options)
    const hasList = want.length > 0

    const anamnese: SurfaceCell = { state: 'ok', text: hasList ? `${want.length} opções` : KIND_TEXT[q.kind], values: want, ref: `${refs.anamnese}.${q.key}` }

    // preferências do plano
    const item = prefs.find((p) => p.answersKey === q.key)
    let preferencias: SurfaceCell
    if (!item) preferencias = { state: 'missing', text: 'Não aparece — o aluno não consegue alterar depois', ref: refs.prefs }
    else {
      const got = item.options ? item.options.map((o) => o.id) : null
      const arg = decl && optKeys[q.key] ? decl.args[optKeys[q.key]] : undefined
      const ref = arg ? `${refs.prefs} usa ${'ref' in arg ? arg.ref : arg.numeric}` : refs.prefs
      const d = got && hasList ? listDiff(want, got) : { missing: [], extra: [] }
      // condição que esconde a pergunta para valores que o gerador trata como relevantes
      const hidden = item.conditional && used.has(q.key) ? item.conditional.excludeValues.filter((v) => comparedValues(mapperSrc ?? '', spec.mastra.mapperFn, item.conditional!.field).has(v)) : []
      if (d.missing.length || d.extra.length)
        preferencias = {
          state: 'diff',
          text: `Opções diferentes${d.missing.length ? ` · faltam ${fmtList(d.missing)}` : ''}${d.extra.length ? ` · sobram ${fmtList(d.extra)}` : ''}`,
          values: got ?? undefined,
          ref,
        }
      else if (hidden.length)
        preferencias = {
          state: 'diff',
          text: `Escondida quando ${item.conditional!.field} = ${fmtList(hidden)} — mas o gerador usa nesse caso`,
          values: got ?? undefined,
          ref,
        }
      else preferencias = { state: 'ok', text: got && hasList ? `Mesmas ${got.length} opções` : 'Editável', ...(got ? { values: got } : {}), ref }
    }

    // resumo do plano
    const row = summary.find((r) => r.keys.includes(q.key))
    let resumo: SurfaceCell
    if (!row) resumo = { state: 'n/a', text: 'Não aparece no resumo' }
    else {
      const shown =
        row.via.kind === 'prefs'
          ? (snap.app.catalogs[row.via.catalog]?.find((p) => p.answersKey === q.key)?.options?.map((o) => o.id) ?? null)
          : row.via.kind === 'labels'
            ? Object.keys(row.via.map)
            : null
      const raw = shown && hasList ? want.filter((v) => !shown.includes(v)) : []
      const via = row.via.kind === 'prefs' ? ` (formata com ${row.via.catalog})` : ''
      resumo = raw.length
        ? { state: 'diff', text: `“${row.label}” mostra o código cru para ${fmtList(raw)}${via}`, values: shown ?? undefined, ref: refs.resumo }
        : { state: 'ok', text: `Aparece como “${row.label}”`, ref: refs.resumo }
    }

    // Mastra (zod do produto)
    const field = schema.shape![q.key]
    let mastra: SurfaceCell
    if (!field) mastra = { state: 'n/a', text: 'Descartado — não chega ao gerador', ref: refs.mastra }
    else {
      const accepted = zodValues(field)
      if (accepted === 'free') mastra = { state: 'free', text: 'Aceita qualquer valor (não valida)', ref: refs.mastra }
      else if (accepted === 'boolean') mastra = { state: 'ok', text: 'Vira verdadeiro/falso', ref: refs.mastra }
      else if (!accepted || !hasList) mastra = { state: 'ok', text: field.type === 'number' ? 'Valida como número' : 'Valida', ref: refs.mastra }
      else {
        const d = listDiff(want, accepted)
        mastra = d.missing.length
          ? { state: 'diff', text: `Rejeita ${fmtList(d.missing)} → geração falha`, values: accepted, ref: refs.mastra }
          : { state: 'ok', text: d.extra.length ? `Valida · aceita também ${fmtList(d.extra)}` : 'Valida as mesmas opções', values: accepted, ref: refs.mastra }
      }
    }

    // gerador: a chave entra no tradutor anamnese → script?
    const gerador: SurfaceCell = used.has(q.key)
      ? { state: 'ok', text: 'Muda o treino', ref: `nxtapp-vps · ${spec.mastra.mapperFn ?? spec.mastra.mapperFile.split('/').pop()}` }
      : { state: 'n/a', text: field ? 'Não muda o treino (informativo)' : 'Não muda o treino' }

    return {
      key: q.key,
      section: SECTIONS[q.key] ?? (item ? item.section : 'Outros'),
      title: q.title,
      kind: q.kind,
      options: q.options,
      surfaces: { anamnese, preferencias, resumo, mastra, gerador },
    }
  })
}

/** Contagem dos cards do Início: perguntas, com algum lugar desencontrado e não editáveis. */
export function questionsHealth(qs: Question[]) {
  return {
    questions: qs.length,
    broken: qs.filter((q) => Object.values(q.surfaces).some((c) => c.state === 'diff')).length,
    notEditable: qs.filter((q) => q.surfaces.preferencias.state === 'missing').length,
  }
}

/**
 * Marca a versão de um trabalho contra a base (main): opções novas/removidas e
 * perguntas novas/removidas/alteradas. As removidas voltam na lista com `change`.
 */
export function compareQuestions(base: Question[], work: Question[]): Question[] {
  const out: Question[] = work.map((q) => {
    const b = base.find((x) => x.key === q.key)
    if (!b) return { ...q, change: 'added', options: q.options.map((o) => ({ ...o, change: 'added' as const })) }
    const added = q.options.filter((o) => !b.options.some((x) => x.value === o.value))
    const removed = b.options.filter((o) => !q.options.some((x) => x.value === o.value))
    const options = [...q.options.map((o) => (added.includes(o) ? { ...o, change: 'added' as const } : o)), ...removed.map((o) => ({ ...o, change: 'removed' as const }))]
    const changed = added.length > 0 || removed.length > 0 || b.title !== q.title || JSON.stringify(b.surfaces) !== JSON.stringify(q.surfaces)
    return { ...q, options, ...(changed ? { change: 'changed' as const } : {}) }
  })
  for (const b of base) if (!work.some((q) => q.key === b.key)) out.push({ ...b, change: 'removed' })
  return out
}
