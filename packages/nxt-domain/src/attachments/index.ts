/** Anexos de pedido ao operador: validação e preparo puros (sem disco, sem rede). */
export {
  ATTACHMENT_LIMITS,
  ATTACHMENT_RENDER_LIMITS,
  AttachmentError,
  type AttachmentErrorCode,
  type AttachmentKind,
} from './errors.js'
export { assertCanAdd, prepareAttachment, type PreparedAttachment, type PreviewSheet } from './prepare.js'
export { readXlsx, type XlsxResult, type XlsxSheet } from './xlsx.js'
export { rowsToMarkdown } from './markdown.js'
export { parseCsv } from './csv.js'
