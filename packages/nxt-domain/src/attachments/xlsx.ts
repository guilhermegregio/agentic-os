/**
 * Leitor xlsx próprio (unzip + XML), sem SheetJS. Lê nomes e ordem das abas, shared
 * strings, células (mescladas ficam vazias, exceto a do canto) e estilos só para
 * reconhecer datas. Fórmulas NUNCA são avaliadas: vale o último valor calculado que o
 * arquivo traz. Relações externas não são seguidas. Pacote com macro, ActiveX ou objeto
 * embutido é recusado.
 */
import { ATTACHMENT_LIMITS, ATTACHMENT_RENDER_LIMITS, AttachmentError, corrupt, dangerous, shortLabel } from './errors.js'
import { ZipReader } from './zip.js'
import { attr, child, children, parseXml, textOf, xmlText, type XmlNode } from './xml.js'

export type XlsxSheet = { name: string; rows: string[][] }
export type XlsxResult = { sheets: XlsxSheet[]; warnings: string[] }

const CT_SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'
const CT_TEMPLATE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml'
const REL_OFFICE_DOC = '/officeDocument'

export type PackageKind = 'xlsx' | 'other'

/**
 * Olha o pacote OOXML: macro/ActiveX/objeto embutido → `dangerous`; workbook de
 * planilha → 'xlsx'; outro zip (docx, zip comum) → 'other'.
 */
export function inspectPackage(zip: ZipReader): PackageKind {
  const names = zip.names()
  const lower = names.map((n) => n.toLowerCase())
  if (lower.some((n) => n.endsWith('vbaproject.bin') || n.endsWith('vbaprojectsignature.bin'))) throw dangerous('macros')

  const ctBytes = zip.read('[Content_Types].xml')
  if (!ctBytes) return 'other'
  const ct = child(parseXml(ctBytes), 'Types')
  const types = [
    ...children(ct, 'Override').map((o) => attr(o, 'ContentType') ?? ''),
    ...children(ct, 'Default').map((d) => attr(d, 'ContentType') ?? ''),
  ].map((t) => t.toLowerCase())
  if (types.some((t) => t.includes('macroenabled') || t.includes('vbaproject'))) throw dangerous('macros')
  if (lower.some((n) => n.includes('/activex/')) || types.some((t) => t.includes('activex'))) throw dangerous('controles ActiveX')
  if (lower.some((n) => n.includes('/embeddings/')) || types.some((t) => t.includes('oleobject'))) throw dangerous('objetos embutidos')

  const main = children(ct, 'Override').find((o) => {
    const t = attr(o, 'ContentType')
    return t === CT_SHEET || t === CT_TEMPLATE
  })
  return main ? 'xlsx' : 'other'
}

export function readXlsx(bytes: Uint8Array): XlsxResult {
  try {
    return readXlsxUnsafe(bytes)
  } catch (err) {
    if (err instanceof AttachmentError) throw err
    throw corrupt() // qualquer surpresa do parser vira "ilegível", nunca um stack na tela
  }
}

function readXlsxUnsafe(bytes: Uint8Array): XlsxResult {
  const zip = new ZipReader(bytes, ATTACHMENT_LIMITS.xlsx)
  if (inspectPackage(zip) !== 'xlsx') throw corrupt()
  const warnings: string[] = []

  // DOCTYPE/ENTITY em QUALQUER parte XML do pacote, lida ou não
  for (const name of zip.names()) {
    const l = name.toLowerCase()
    if (l.endsWith('.xml') || l.endsWith('.rels') || l.endsWith('.vml')) xmlText(zip.read(name) ?? new Uint8Array())
  }

  let externals = 0
  for (const name of zip.names()) {
    if (!name.toLowerCase().endsWith('.rels')) continue
    const rels = child(parseXml(zip.read(name)!), 'Relationships')
    externals += children(rels, 'Relationship').filter((r) => attr(r, 'TargetMode')?.toLowerCase() === 'external').length
  }
  if (externals > 0) warnings.push(`${externals} relação(ões) externa(s) (links ou planilhas externas) ignorada(s): nada foi seguido.`)

  const workbookPath = officeDocumentPath(zip)
  const wbBytes = zip.read(workbookPath)
  if (!wbBytes) throw corrupt()
  const workbook = child(parseXml(wbBytes), 'workbook')
  const rels = relsOf(zip, workbookPath)

  const date1904 = ['1', 'true'].includes(attr(child(workbook, 'workbookPr'), 'date1904') ?? '')
  const sheetEls = children(child(workbook, 'sheets'), 'sheet')
  if (sheetEls.length === 0) throw corrupt()
  if (sheetEls.length > ATTACHMENT_LIMITS.xlsx.maxSheets) throw dangerous(`mais de ${ATTACHMENT_LIMITS.xlsx.maxSheets} abas`)

  const shared = readSharedStrings(zip, rels.byType('/sharedStrings') ?? resolve(workbookPath, 'sharedStrings.xml'))
  const styles = readStyles(zip, rels.byType('/styles') ?? resolve(workbookPath, 'styles.xml'))

  const sheets: XlsxSheet[] = []
  for (const el of sheetEls) {
    const name = attr(el, 'name') ?? `Aba ${sheets.length + 1}`
    const state = attr(el, 'state')
    if (state === 'hidden' || state === 'veryHidden') warnings.push(`aba "${shortLabel(name)}" está oculta no arquivo.`)
    const rel = rels.byId(attr(el, 'id') ?? '')
    if (!rel || rel.external) {
      sheets.push({ name, rows: [] })
      continue
    }
    const sheetBytes = zip.read(rel.path)
    if (!sheetBytes) throw corrupt()
    const { rows, formulas } = readSheet(parseXml(sheetBytes), name, shared, styles, date1904)
    if (formulas) warnings.push(`aba "${shortLabel(name)}" tem fórmulas: mostrando o último valor calculado (nenhuma fórmula é recalculada).`)
    sheets.push({ name, rows })
  }
  return { sheets, warnings }
}

// --- caminhos e relações (tudo dentro do Map do zip; nada vira caminho em disco) ---

function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return normalize(target.slice(1))
  const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : ''
  return normalize(dir + target)
}

function normalize(path: string): string {
  const out: string[] = []
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (out.length === 0) throw corrupt()
      out.pop()
    } else out.push(seg)
  }
  return out.join('/')
}

type Rel = { id: string; type: string; path: string; external: boolean }

function relsOf(zip: ZipReader, part: string) {
  const dir = part.includes('/') ? part.slice(0, part.lastIndexOf('/') + 1) : ''
  const file = part.slice(dir.length)
  const bytes = zip.read(`${dir}_rels/${file}.rels`)
  const list: Rel[] = []
  if (bytes) {
    for (const r of children(child(parseXml(bytes), 'Relationships'), 'Relationship')) {
      const external = attr(r, 'TargetMode')?.toLowerCase() === 'external'
      const target = attr(r, 'Target') ?? ''
      list.push({
        id: attr(r, 'Id') ?? '',
        type: attr(r, 'Type') ?? '',
        external,
        path: external ? '' : resolve(part, target),
      })
    }
  }
  return {
    byId: (id: string) => list.find((r) => r.id === id),
    byType: (suffix: string) => list.find((r) => !r.external && r.type.endsWith(suffix))?.path,
  }
}

function officeDocumentPath(zip: ZipReader): string {
  const root = zip.read('_rels/.rels')
  if (root) {
    for (const r of children(child(parseXml(root), 'Relationships'), 'Relationship')) {
      if ((attr(r, 'Type') ?? '').endsWith(REL_OFFICE_DOC) && attr(r, 'TargetMode')?.toLowerCase() !== 'external') {
        return resolve('', attr(r, 'Target') ?? '')
      }
    }
  }
  return 'xl/workbook.xml'
}

// --- shared strings e estilos ---

function richText(node: unknown): string {
  // <si><t>..</t></si> ou <si><r><t>..</t></r>...</si>; <rPh> (fonético) fica de fora
  const runs = children(node, 'r')
  if (runs.length > 0) return runs.map((r) => children(r, 't').map(textOf).join('')).join('')
  return children(node, 't').map(textOf).join('')
}

function readSharedStrings(zip: ZipReader, path: string): string[] {
  const bytes = zip.read(path)
  if (!bytes) return []
  return children(child(parseXml(bytes), 'sst'), 'si').map(richText)
}

type CellFormat = 'date' | 'percent' | 'plain'
const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])
const BUILTIN_PERCENT_FMTS = new Set([9, 10])

function classifyFormatCode(code: string): CellFormat {
  const bare = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[(?!h\]|hh\]|m\]|mm\]|s\]|ss\])[^\]]*\]/gi, '')
  if (/[dmyhs]/i.test(bare)) return 'date'
  if (bare.includes('%')) return 'percent'
  return 'plain'
}

function readStyles(zip: ZipReader, path: string): CellFormat[] {
  const bytes = zip.read(path)
  if (!bytes) return []
  const ss = child(parseXml(bytes), 'styleSheet')
  const custom = new Map<number, CellFormat>()
  for (const f of children(child(ss, 'numFmts'), 'numFmt')) {
    custom.set(Number(attr(f, 'numFmtId')), classifyFormatCode(attr(f, 'formatCode') ?? ''))
  }
  return children(child(ss, 'cellXfs'), 'xf').map((xf) => {
    const id = Number(attr(xf, 'numFmtId') ?? 0)
    if (custom.has(id)) return custom.get(id)!
    if (BUILTIN_DATE_FMTS.has(id)) return 'date'
    if (BUILTIN_PERCENT_FMTS.has(id)) return 'percent'
    return 'plain'
  })
}

// --- células ---

const MAX_COL = 16_384
const MAX_ROW = 1_048_576
/** Linhas × colunas da grade montada por aba. */
const MAX_GRID_CELLS = 4_000_000

function colIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function parseRef(ref: string): { row: number; col: number } | undefined {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/.exec(ref.toUpperCase())
  if (!m) return undefined
  const col = colIndex(m[1]!)
  const row = Number(m[2]) - 1
  if (col < 0 || col >= MAX_COL || row < 0 || row >= MAX_ROW) return undefined
  return { row, col }
}

function formatNumber(raw: string): string {
  const n = Number(raw)
  if (raw.trim() === '' || !Number.isFinite(n)) return raw
  return String(Number(n.toPrecision(15)))
}

function formatDate(raw: string, date1904: boolean): string {
  const serial = Number(raw)
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return formatNumber(raw)
  const days = serial + (date1904 ? 1462 : 0)
  const ms = Math.round(days * 86_400_000 / 1000) * 1000
  const d = new Date(Date.UTC(1899, 11, 30) + ms)
  const iso = d.toISOString() // yyyy-mm-ddThh:mm:ss.sssZ
  const date = iso.slice(0, 10)
  const time = iso.slice(11, 19).replace(/:00$/, '')
  if (serial < 1) return time
  return Number.isInteger(serial) ? date : `${date} ${time}`
}

function cellValue(c: unknown, shared: string[], styles: CellFormat[], date1904: boolean): string {
  const t = attr(c, 't') ?? 'n'
  if (t === 'inlineStr') return richText(child(c, 'is'))
  const v = textOf(child(c, 'v'))
  switch (t) {
    case 's': {
      const i = Number(v)
      if (!Number.isInteger(i) || i < 0 || i >= shared.length) throw corrupt()
      return shared[i]!
    }
    case 'str':
    case 'e':
      return v
    case 'b':
      return v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v
    case 'd':
      return v
    default: {
      if (v === '') return ''
      const fmt = styles[Number(attr(c, 's') ?? 0)] ?? 'plain'
      if (fmt === 'date') return formatDate(v, date1904)
      if (fmt === 'percent' && Number.isFinite(Number(v))) return `${formatNumber(String(Number(v) * 100))}%`
      return formatNumber(v)
    }
  }
}

function readSheet(
  root: XmlNode,
  sheetName: string,
  shared: string[],
  styles: CellFormat[],
  date1904: boolean,
): { rows: string[][]; formulas: boolean } {
  const ws = child(root, 'worksheet')
  const label = shortLabel(sheetName)
  const { maxRowsPerSheet } = ATTACHMENT_LIMITS.xlsx
  const { maxColumnsPerSheet } = ATTACHMENT_RENDER_LIMITS
  const cells = new Map<number, Map<number, string>>()
  let formulas = false
  let lastRow = -1
  let lastCol = -1
  let rowCursor = -1

  for (const rowEl of children(child(ws, 'sheetData'), 'row')) {
    const rAttr = attr(rowEl, 'r')
    const rowIdx = rAttr === undefined ? rowCursor + 1 : Number(rAttr) - 1
    if (!Number.isInteger(rowIdx) || rowIdx < 0 || rowIdx >= MAX_ROW) throw corrupt()
    rowCursor = rowIdx
    let colCursor = -1
    for (const c of children(rowEl, 'c')) {
      const ref = attr(c, 'r')
      let col: number
      if (ref === undefined) col = colCursor + 1
      else {
        const p = parseRef(ref)
        if (!p || p.row !== rowIdx) throw corrupt()
        col = p.col
      }
      colCursor = col
      if (child(c, 'f') !== undefined) formulas = true
      const value = cellValue(c, shared, styles, date1904)
      if (value === '') continue
      if (rowIdx + 1 > maxRowsPerSheet) throw dangerous(`aba "${label}" passa de ${maxRowsPerSheet.toLocaleString('pt-BR')} linhas`)
      if (col + 1 > maxColumnsPerSheet) throw dangerous(`aba "${label}" passa de ${maxColumnsPerSheet.toLocaleString('pt-BR')} colunas`)
      let row = cells.get(rowIdx)
      if (!row) cells.set(rowIdx, (row = new Map()))
      row.set(col, value)
    }
  }

  // mescladas: só a célula do canto superior esquerdo guarda valor
  for (const m of children(child(ws, 'mergeCells'), 'mergeCell')) {
    const [a, b] = (attr(m, 'ref') ?? '').split(':')
    const from = parseRef(a ?? '')
    const to = parseRef(b ?? a ?? '')
    if (!from || !to) throw corrupt()
    for (const [r, row] of cells) {
      if (r < from.row || r > to.row) continue
      for (const col of [...row.keys()]) {
        if (col < from.col || col > to.col || (r === from.row && col === from.col)) continue
        row.delete(col)
      }
    }
  }

  for (const [r, row] of cells) {
    if (row.size === 0) continue
    lastRow = Math.max(lastRow, r)
    for (const col of row.keys()) lastCol = Math.max(lastCol, col)
  }

  if ((lastRow + 1) * (lastCol + 1) > MAX_GRID_CELLS) throw dangerous(`aba "${label}" grande demais`)
  const rows: string[][] = []
  for (let r = 0; r <= lastRow; r++) {
    const src = cells.get(r)
    const out = new Array<string>(lastCol + 1).fill('')
    if (src) for (const [col, v] of src) out[col] = v
    rows.push(out)
  }
  return { rows, formulas }
}
