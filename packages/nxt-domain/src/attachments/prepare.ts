/**
 * Prepara um anexo para o operador: valida (tamanho, tipo pelo conteúdo, segurança) e
 * converte. xlsx/csv viram tabelas markdown (+ preview da tela); md/txt vão como texto;
 * pdf/imagem só são validados e seguem nativos. Puro: não grava nada, e o nome do
 * arquivo só é exibido, nunca usado como caminho.
 */
import { createHash } from 'node:crypto'
import { parseCsv } from './csv.js'
import { detect } from './detect.js'
import {
  ATTACHMENT_LIMITS,
  ATTACHMENT_RENDER_LIMITS,
  AttachmentError,
  MESSAGES,
  corrupt,
  shortLabel,
  type AttachmentKind,
} from './errors.js'
import { compactRows, rowsToMarkdown } from './markdown.js'
import { readXlsx } from './xlsx.js'

export type PreviewSheet = { name: string; rows: string[][]; truncated: boolean }

export type PreparedAttachment = {
  /** Nome original, só para exibir: nunca vira caminho. */
  name: string
  size: number
  sha256: string
  kind: AttachmentKind
  /** Detectado pelo conteúdo (magic bytes), não pela extensão. */
  mediaType: string
  agent: { type: 'markdown'; text: string } | { type: 'native'; mediaType: string }
  preview?: { sheets: PreviewSheet[] }
  warnings: string[]
}

/** O 11º anexo lança `too-many`; os já aceitos não mudam. */
export function assertCanAdd(alreadyAccepted: number): void {
  if (alreadyAccepted >= ATTACHMENT_LIMITS.maxFiles) throw new AttachmentError('too-many', MESSAGES.tooMany)
}

/** Nome para exibição: sem diretórios, sem caracteres de controle, tamanho limitado. */
export function displayName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '').normalize('NFC')
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim()
  return (clean || 'anexo').slice(0, 255)
}

function sheetsToAgent(sheets: { name: string; rows: string[][] }[], warnings: string[]) {
  const { markdownRowsPerSheet, previewRowsPerSheet } = ATTACHMENT_RENDER_LIMITS
  const parts: string[] = []
  const preview: PreviewSheet[] = []
  for (const s of sheets) {
    const rows = compactRows(s.rows)
    parts.push(rowsToMarkdown(s.name, rows, { maxRows: markdownRowsPerSheet }))
    if (rows.length > markdownRowsPerSheet) {
      warnings.push(`aba "${shortLabel(s.name)}": ${rows.length - markdownRowsPerSheet} linhas omitidas para o operador.`)
    }
    preview.push({ name: s.name, rows: rows.slice(0, previewRowsPerSheet), truncated: rows.length > previewRowsPerSheet })
  }
  return { text: parts.join('\n\n'), preview: { sheets: preview } }
}

export async function prepareAttachment(input: { name: string; bytes: Uint8Array }): Promise<PreparedAttachment> {
  const { bytes } = input
  if (bytes.length > ATTACHMENT_LIMITS.maxFileBytes) throw new AttachmentError('too-large', MESSAGES.tooLarge)
  const name = displayName(input.name)
  const base = {
    name,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }

  try {
    const d = detect(input.name, bytes)
    const warnings: string[] = []
    switch (d.kind) {
      case 'pdf':
      case 'image':
        return { ...base, kind: d.kind, mediaType: d.mediaType, agent: { type: 'native', mediaType: d.mediaType }, warnings }
      case 'text':
        return { ...base, kind: 'text', mediaType: d.mediaType, agent: { type: 'markdown', text: d.text!.replace(/^﻿/, '') }, warnings }
      case 'csv': {
        const rows = parseCsv(d.text!.replace(/^﻿/, ''))
        const sheetName = name.replace(/\.csv$/i, '') || 'CSV'
        const { text, preview } = sheetsToAgent([{ name: sheetName, rows }], warnings)
        return { ...base, kind: 'csv', mediaType: d.mediaType, agent: { type: 'markdown', text }, preview, warnings }
      }
      case 'xlsx': {
        const book = readXlsx(bytes)
        warnings.push(...book.warnings)
        const { text, preview } = sheetsToAgent(book.sheets, warnings)
        return { ...base, kind: 'xlsx', mediaType: d.mediaType, agent: { type: 'markdown', text }, preview, warnings }
      }
    }
  } catch (err) {
    if (err instanceof AttachmentError) throw err
    throw corrupt()
  }
}
