// Referência das regras de um gerador e leitura das cópias que o `parity.ts` compara.
//
// Fonte única: `nxt-training-agents/skills/<gerador>/rules.json`, validado pelo
// `ProductRulesSchema`. Enquanto não existe (ou não passa no zod), a referência é o
// SCRIPT, que é o que gera o treino. Nada aqui escreve em repo: só `read`.
//
// Cópias lidas além de skill/script: catálogo de vídeos (`exercise-catalog.ts`, com o
// CSV como reserva), lista curada do n8n (`CURATED_EN` do parser) e tier-list do
// validador (Apêndice D do `validator-prompt.md`, no vault-nxt). Nomes ficam como
// escritos — só trim, espaço duplo e NFC. Sinônimo/alias nunca é resolvido.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseCsv } from '../attachments/csv.js'
import type { Roots } from '../registry.js'
import { constInit, read } from '../source.js'
import { copiesOf } from './copies.js'
import { rulesFromScript } from './from-script.js'
import { rulesFromSkill } from './from-skill.js'
import { generator, pairOf } from './generators.js'
import { cleanName, slug } from './markdown.js'
import { ProductRulesSchema } from './schema.js'
import type { ProductRules } from './types.js'

/** Aviso quando a referência é o script (texto do contrato). */
export const NO_SOURCE_NOTICE = 'ainda sem fonte única: mostrando o script, que é o que gera o treino'

export type ResolvedRules = {
  rules: ProductRules
  origin: 'fonte-unica' | 'script'
  /** `rules.json` existe mas não passa no zod (ou não é JSON): mostra o script. */
  sourceErrors?: string[]
}

/** Caminho da fonte única no repo agents (o mesmo do mapa de cópias). */
export const sourcePath = (generatorId: string) => {
  const g = generator(generatorId)
  return `skills/${g.skill ?? g.id}/rules.json`
}

/** Aviso da origem para a tela. */
export function originNotice(r: ResolvedRules, generatorId: string): string {
  if (r.origin === 'fonte-unica') return `regras da fonte única do gerador (nxt-training-agents/${sourcePath(generatorId)})`
  return NO_SOURCE_NOTICE
}

/** Valida o texto de um `rules.json`; devolve as regras ou as mensagens de erro. */
export function parseSource(text: string, generatorId: string): { rules: ProductRules } | { errors: string[] } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    return { errors: [`rules.json não é JSON válido: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const v = ProductRulesSchema.safeParse(json)
  if (!v.success) return { errors: v.error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(raiz)'}: ${i.message}`) }
  if (v.data.generatorId !== generatorId) return { errors: [`generatorId: "${v.data.generatorId}" no arquivo do gerador ${generatorId}`] }
  return { rules: { ...v.data, origin: 'fonte-unica' } }
}

/**
 * Regras de referência do gerador: a fonte única se existe e é válida; senão o script
 * (com `sourceErrors` quando o arquivo existe e é inválido).
 */
export async function resolveRules(roots: Roots, generatorId: string, script: () => Promise<ProductRules> = () => rulesFromScript(roots, generatorId)): Promise<ResolvedRules> {
  const text = await read(roots.agents, sourcePath(generatorId))
  if (text === null) return { rules: await script(), origin: 'script' }
  const parsed = parseSource(text, generatorId)
  if ('rules' in parsed) return { rules: parsed.rules, origin: 'fonte-unica' }
  return { rules: await script(), origin: 'script', sourceErrors: parsed.errors }
}

// ---------------------------------------------------------------------------
// Catálogos das cópias que não são skill/script
// ---------------------------------------------------------------------------

/** Exercício do catálogo de vídeos do app (`EXERCISE_CATALOG`). */
export type VideoEntry = { name: string; slug: string; group?: string; video: string | null; nameEn?: string }
/** Linha do Apêndice D do validador: `Nome | tier | grupo | tipo | equipamento | aliases`. */
export type ValidatorEntry = { name: string; tier: string; group?: string; type?: string }

export const VIDEO_CATALOG = 'apps/nxt-agents/src/lib/exercise-catalog.ts'
export const VIDEO_CSV = 'specs/exercicios-unificados-com-videos.csv'
export const N8N_PARSER = 'apps/n8n-workflows/workflows/weight-training-free/nxt-app-weight-training-free-06-ai-parser.json'
export const VALIDATOR_PROMPT = '10-projects/nxt-training-agents/specs/validator-prompt.md'

const orNull = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null)

/** `EXERCISE_CATALOG` do `exercise-catalog.ts` (JSON gerado); CSV de reserva. `null` = nenhum dos dois. */
export async function readVideoCatalog(mastraRoot: string): Promise<VideoEntry[] | null> {
  const ts = await read(mastraRoot, VIDEO_CATALOG)
  const init = ts && constInit(ts, 'EXERCISE_CATALOG')
  if (init) {
    try {
      const rows = JSON.parse(init) as Record<string, unknown>[]
      return rows.map((r) => {
        const name = cleanName(String(r.name_canonical ?? r.name_br ?? ''))
        return { name, slug: String(r.name_slug ?? slug(name)), group: orNull(r.group) ?? undefined, video: orNull(r.video_url), nameEn: orNull(r.name_en) ?? undefined }
      })
    } catch {
      /* cai para o CSV */
    }
  }
  const csv = await read(mastraRoot, VIDEO_CSV)
  if (!csv) return null
  const [head, ...rows] = parseCsv(csv, ',')
  // nome exato primeiro (o CSV real tem `Video_url` e `video_url`), depois sem caixa
  const at = (k: string) => {
    const exact = head.findIndex((h) => h.trim() === k)
    return exact >= 0 ? exact : head.findIndex((h) => h.trim().toLowerCase() === k)
  }
  const [iName, iGroup, iVideo] = [at('exercicio'), at('grupo_muscular'), at('video_url')]
  if (iName < 0) return null
  return rows
    .filter((r) => r[iName]?.trim())
    .map((r) => {
      const name = cleanName(r[iName])
      return { name, slug: slug(name), group: orNull(r[iGroup]) ?? undefined, video: orNull(r[iVideo]) }
    })
}

/** Nomes (em inglês) do `CURATED_EN` do nó `ValidateCuratedList` do parser do n8n. */
export async function readN8nCurated(appRoot: string): Promise<string[] | null> {
  const text = await read(appRoot, N8N_PARSER)
  if (!text) return null
  let code = ''
  try {
    const wf = JSON.parse(text) as { nodes?: { name?: string; parameters?: { jsCode?: string } }[] }
    code = wf.nodes?.find((n) => n.name === 'ValidateCuratedList')?.parameters?.jsCode ?? ''
  } catch {
    return null
  }
  const m = /CURATED_EN\s*=\s*new Set\(\s*\[([\s\S]*?)\]\s*\)/.exec(code)
  if (!m) return null
  return [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((x) => cleanName(x[1] ?? x[2]))
}

/** Tier-list de um nível do validador (`D.1`, `D.2`, `D.3`). `null` = vault ou seção ausente. */
export async function readValidatorList(vaultNxt: string | null | undefined, section: string): Promise<ValidatorEntry[] | null> {
  if (!vaultNxt) return null
  const text = await read(vaultNxt, VALIDATOR_PROMPT)
  if (!text) return null
  const start = text.search(new RegExp(`^## ${section.replace('.', '\\.')}\\b`, 'm'))
  if (start < 0) return null
  const rest = text.slice(start + 3)
  const end = rest.search(/^#{1,2} /m)
  const body = end < 0 ? rest : rest.slice(0, end)
  const fence = /```[^\n]*\n([\s\S]*?)```/.exec(body)
  if (!fence) return null
  return fence[1]
    .split('\n')
    .map((l) => l.split('|').map((c) => cleanName(c)))
    .filter((c) => c.length >= 2 && c[0] && c[1])
    .map(([name, tier, group, type]) => ({ name, tier, ...(group ? { group } : {}), ...(type ? { type } : {}) }))
}

/** Seção do Apêndice D do validador para o gerador (pelo mapa de cópias). */
export function validatorSection(generatorId: string): string | null {
  const c = copiesOf(generatorId).find((x) => x.copy === 'validador' && /Apêndice D\./.test(x.symbol ?? ''))
  return c ? /D\.\d+/.exec(c.symbol!)![0] : null
}

// ---------------------------------------------------------------------------
// Leitor com memória: uma rodada (check ou tela) lê cada coisa uma vez só
// ---------------------------------------------------------------------------

/** O que o `parity.ts` compara com a referência. Ausente/`null` = a cópia não foi lida. */
export type RuleCopies = {
  script: ProductRules
  skill?: ProductRules | null
  /** Gerador base: o par `-lesao` (script e, se houver, skill), que duplica a regra base. */
  lesao?: ProductRules[]
  video?: VideoEntry[] | null
  validador?: ValidatorEntry[] | null
  /** `CURATED_EN` do n8n. */
  n8n?: string[] | null
}

export type RulesReaderOptions = {
  /** Raiz do vault-nxt (validador). Default: irmão do repo agents da main, se existir. */
  vaultNxt?: string | null
  /** Extrações `tsx` simultâneas (default 2: a máquina tem pouca memória). */
  concurrency?: number
}

/** Vault-nxt ao lado dos repos (`<codeDir>/vault-nxt`), se existir. */
export const defaultVaultNxt = (roots: Roots): string | null => {
  const p = join(dirname(roots.agents), 'vault-nxt')
  return existsSync(p) ? p : null
}

export function rulesReader(roots: Roots, opts: RulesReaderOptions = {}) {
  const memo = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    if (!memo.has(key)) memo.set(key, fn())
    return memo.get(key) as Promise<T>
  }
  // fila simples para as extrações por subprocesso
  const limit = Math.max(1, opts.concurrency ?? 2)
  let running = 0
  const queue: (() => void)[] = []
  const slot = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running >= limit) await new Promise<void>((r) => queue.push(r))
    running++
    try {
      return await fn()
    } finally {
      running--
      queue.shift()?.()
    }
  }
  const vault = opts.vaultNxt === undefined ? defaultVaultNxt(roots) : opts.vaultNxt

  const reader = {
    roots,
    script: (id: string) => once(`script:${id}`, () => slot(() => rulesFromScript(roots, id))),
    skill: (id: string) => once(`skill:${id}`, () => rulesFromSkill(roots, id).catch(() => null)),
    resolve: (id: string) => once(`resolve:${id}`, () => resolveRules(roots, id, () => reader.script(id))),
    video: () => once('video', () => readVideoCatalog(roots.mastra)),
    n8n: () => once('n8n', () => readN8nCurated(roots.app)),
    validator: (section: string) => once(`validator:${section}`, () => readValidatorList(vault, section)),

    /** Todas as cópias do gerador que se aplicam a ele. */
    async copies(id: string): Promise<RuleCopies> {
      const g = generator(id)
      const out: RuleCopies = { script: await reader.script(id), skill: await reader.skill(id) }
      if (g.product !== 'weight-training') return out
      const pair = pairOf(id)
      if (g.kind === 'base' && pair) out.lesao = [await reader.script(pair.id), await reader.skill(pair.id)].filter((x): x is ProductRules => !!x)
      const section = validatorSection(id)
      const [video, n8n, validador] = await Promise.all([reader.video(), reader.n8n(), section ? reader.validator(section) : null])
      Object.assign(out, { video, n8n, validador })
      return out
    },
  }
  return reader
}

export type RulesReader = ReturnType<typeof rulesReader>
