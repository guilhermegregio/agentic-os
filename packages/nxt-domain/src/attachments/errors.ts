/**
 * Limites e erro dos anexos. Anexo é entrada não confiável: qualquer coisa fora do
 * esperado vira `AttachmentError`, com mensagem em pt-BR pronta para a tela.
 */

export const ATTACHMENT_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxFiles: 10,
  xlsx: {
    maxUncompressedBytes: 60 * 1024 * 1024,
    maxSheets: 50,
    maxRowsPerSheet: 20_000,
    maxEntries: 2_000,
  },
} as const

/** Quanto de cada aba vai para o agent (markdown) e para a tela (preview). */
export const ATTACHMENT_RENDER_LIMITS = {
  /** Colunas usadas além disso: planilha recusada (protege a montagem da grade). */
  maxColumnsPerSheet: 1_000,
  markdownRowsPerSheet: 2_000,
  previewRowsPerSheet: 100,
} as const

export type AttachmentKind = 'xlsx' | 'csv' | 'pdf' | 'image' | 'text'
export type AttachmentErrorCode = 'too-large' | 'too-many' | 'unsupported' | 'corrupt' | 'dangerous'

export class AttachmentError extends Error {
  readonly code: AttachmentErrorCode
  constructor(code: AttachmentErrorCode, message: string) {
    super(message)
    this.name = 'AttachmentError'
    this.code = code
  }
}

export const MESSAGES = {
  tooLarge: 'O arquivo passa de 10 MB.',
  tooMany: 'No máximo 10 anexos por pedido.',
  unsupported: 'Tipo de arquivo não aceito (aceitos: xlsx, csv, pdf, imagem, md, txt).',
  empty: 'O arquivo está vazio.',
  corrupt: 'Planilha corrompida ou ilegível.',
  textNotUtf8: 'Arquivo de texto ilegível (precisa ser UTF-8, sem bytes binários).',
  dangerous: (reason: string) => `Planilha com conteúdo perigoso (${reason}): recusada.`,
} as const

export const corrupt = () => new AttachmentError('corrupt', MESSAGES.corrupt)
export const dangerous = (reason: string) => new AttachmentError('dangerous', MESSAGES.dangerous(reason))
export const unsupported = () => new AttachmentError('unsupported', MESSAGES.unsupported)

/** Nome vindo do usuário dentro de uma mensagem: curto e sem controle. */
export function shortLabel(s: string, max = 40): string {
  // eslint-disable-next-line no-control-regex
  const clean = s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}
