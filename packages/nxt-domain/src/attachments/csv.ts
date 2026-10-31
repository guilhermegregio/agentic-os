/**
 * CSV RFC 4180 próprio: aspas (com `""` como escape), quebra de linha dentro de aspas,
 * `\r\n`/`\n`/`\r`. Separador `;` ou `,`, detectado pela primeira linha (fora de aspas).
 */
import { ATTACHMENT_LIMITS, ATTACHMENT_RENDER_LIMITS, corrupt, dangerous } from './errors.js'

export function detectDelimiter(text: string): ';' | ',' {
  let semi = 0
  let comma = 0
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') quoted = !quoted
    else if (!quoted && (ch === '\n' || ch === '\r')) break
    else if (!quoted && ch === ';') semi++
    else if (!quoted && ch === ',') comma++
  }
  return semi > comma ? ';' : ','
}

export function parseCsv(text: string, delimiter: ';' | ',' = detectDelimiter(text)): string[][] {
  const { maxRowsPerSheet } = ATTACHMENT_LIMITS.xlsx
  const { maxColumnsPerSheet } = ATTACHMENT_RENDER_LIMITS
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0

  const endField = () => {
    row.push(field)
    field = ''
    if (row.length > maxColumnsPerSheet) throw dangerous(`passa de ${maxColumnsPerSheet.toLocaleString('pt-BR')} colunas`)
  }
  const endRow = () => {
    endField()
    rows.push(row)
    row = []
    if (rows.length > maxRowsPerSheet) throw dangerous(`passa de ${maxRowsPerSheet.toLocaleString('pt-BR')} linhas`)
  }

  while (i < text.length) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
      } else field += ch
      i++
      continue
    }
    if (ch === '"' && field === '') quoted = true
    else if (ch === delimiter) endField()
    else if (ch === '\r') {
      endRow()
      if (text[i + 1] === '\n') i++
    } else if (ch === '\n') endRow()
    else field += ch // aspa solta no meio do campo: literal
    i++
  }
  if (quoted) throw corrupt() // aspas abertas até o fim
  if (field !== '' || row.length > 0) endRow()
  return rows
}
