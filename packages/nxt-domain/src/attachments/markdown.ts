/**
 * Linhas → tabela markdown (GFM). Uma tabela por aba, título `### <aba>`; a primeira
 * linha não vazia é o cabeçalho. Linha totalmente vazia sai; colunas vazias à direita
 * também. `|`, `\` e quebras de linha nas células são escapados.
 */
import { ATTACHMENT_RENDER_LIMITS } from './errors.js'

export function escapeCell(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n|\r|\n/g, '<br>')
    .trim()
}

/** Remove linhas totalmente vazias e colunas vazias à direita. */
export function compactRows(rows: string[][]): string[][] {
  const kept = rows.filter((r) => r.some((c) => c.trim() !== ''))
  let width = 0
  for (const r of kept) {
    for (let i = r.length - 1; i >= width; i--) {
      if (r[i]!.trim() !== '') {
        width = i + 1
        break
      }
    }
  }
  return kept.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
}

export type MarkdownOptions = { maxRows?: number }

export function rowsToMarkdown(sheetName: string, rows: string[][], opts: MarkdownOptions = {}): string {
  const maxRows = opts.maxRows ?? ATTACHMENT_RENDER_LIMITS.markdownRowsPerSheet
  const title = `### ${sheetName.replace(/[\r\n]+/g, ' ').trim() || 'Aba'}`
  const all = compactRows(rows)
  if (all.length === 0) return `${title}\n\n_(aba vazia)_`

  const shown = all.slice(0, Math.max(1, maxRows))
  const omitted = all.length - shown.length
  const line = (r: string[]) => `| ${r.map(escapeCell).join(' | ')} |`
  const [header, ...body] = shown
  const out = [title, '', line(header!), `| ${header!.map(() => '---').join(' | ')} |`, ...body.map(line)]
  if (omitted > 0) out.push('', `_(${omitted} linhas omitidas)_`)
  return out.join('\n')
}
