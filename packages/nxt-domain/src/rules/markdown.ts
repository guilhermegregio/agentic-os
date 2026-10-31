// Leitura de markdown das skills: tabelas (colunas achadas pelo cabeçalho), títulos e
// bullets, cada um com a linha de origem. Não interpreta conteúdo — isso é do
// `from-skill.ts`. Linha de tabela com nº de células diferente do cabeçalho vem
// marcada como `broken` para o chamador mandar para `unparsed`.

export type MdHeading = { level: number; text: string; line: number }

export type MdRow = { line: number; raw: string; cells: string[]; broken: boolean }

export type MdTable = {
  line: number
  headers: string[]
  rows: MdRow[]
  /** Títulos em vigor na tabela, do nível 1 ao mais interno (índice = nível − 1). */
  context: (string | undefined)[]
}

export type MdBullet = { line: number; text: string; context: (string | undefined)[] }

export type MdDoc = { headings: MdHeading[]; tables: MdTable[]; bullets: MdBullet[] }

/** Nome como está escrito: só trim, espaço duplo colapsado e Unicode NFC. */
export const cleanName = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()

/** Célula sem marcação de ênfase/código em volta (`**S**` → `S`). */
export const plain = (s: string) => cleanName(s.replace(/\*\*|__|`/g, ''))

/** Chave de comparação de cabeçalho: sem acento, sem emoji, minúscula. */
export const headerKey = (s: string) =>
  plain(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N} ./+?()-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

export const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const isRow = (l: string) => /^\s*\|/.test(l)
const isSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)

export function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
    } else if (s[i] === '|') {
      out.push(cur.trim())
      cur = ''
    } else cur += s[i]
  }
  out.push(cur.trim())
  return out
}

export function parseMarkdown(src: string): MdDoc {
  const lines = src.split(/\r?\n/)
  const headings: MdHeading[] = []
  const tables: MdTable[] = []
  const bullets: MdBullet[] = []
  const ctx: (string | undefined)[] = []
  let fence = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(```|~~~)/.test(l)) {
      fence = !fence
      continue
    }
    if (fence) continue
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l)
    if (h) {
      const level = h[1].length
      ctx.length = level
      ctx[level - 1] = h[2]
      headings.push({ level, text: h[2], line: i + 1 })
      continue
    }
    if (isRow(l) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const headers = splitRow(l)
      const table: MdTable = { line: i + 1, headers, rows: [], context: [...ctx] }
      let j = i + 2
      for (; j < lines.length && isRow(lines[j]); j++) {
        const cells = splitRow(lines[j])
        table.rows.push({ line: j + 1, raw: lines[j].trim(), cells, broken: cells.length !== headers.length })
      }
      tables.push(table)
      i = j - 1
      continue
    }
    const b = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(l)
    if (b && b[1].trim()) bullets.push({ line: i + 1, text: b[1].trim(), context: [...ctx] })
  }
  return { headings, tables, bullets }
}

/** Índice da primeira coluna cujo cabeçalho casa com algum padrão; -1 se nenhuma. */
export function col(headers: string[], ...patterns: RegExp[]): number {
  const keys = headers.map(headerKey)
  for (const p of patterns) {
    const i = keys.findIndex((k) => p.test(k))
    if (i >= 0) return i
  }
  return -1
}

/** Célula da coluna (ou `undefined` se a coluna não existe ou a célula está vazia). */
export function cell(row: MdRow, i: number): string | undefined {
  if (i < 0) return undefined
  const v = row.cells[i]
  return v === undefined || v.trim() === '' ? undefined : v.trim()
}

/** Título mais interno do contexto (ou de um nível específico). */
export function ctxAt(context: (string | undefined)[], level?: number): string | undefined {
  if (level) return context[level - 1]
  for (let i = context.length - 1; i >= 0; i--) if (context[i]) return context[i]
  return undefined
}
