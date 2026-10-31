/**
 * Tipo pelo conteúdo (magic bytes), nunca só pela extensão. A extensão precisa bater
 * com o conteúdo; se não bater, `unsupported`. Pacote com macro é `dangerous` qualquer
 * que seja a extensão.
 */
import { AttachmentError, MESSAGES, unsupported, type AttachmentKind } from './errors.js'
import { inspectPackage } from './xlsx.js'
import { ZipReader } from './zip.js'

export type Detected = { kind: AttachmentKind; mediaType: string; text?: string }

const XLSX_MEDIA = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const IMAGE_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

const TEXT_EXT: Record<string, { kind: AttachmentKind; mediaType: string }> = {
  csv: { kind: 'csv', mediaType: 'text/csv' },
  md: { kind: 'text', mediaType: 'text/markdown' },
  txt: { kind: 'text', mediaType: 'text/plain' },
}

export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? '' : base.slice(dot + 1).toLowerCase()
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function sniffBinary(b: Uint8Array): 'zip' | { mediaType: string; kind: 'pdf' | 'image' } | undefined {
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return 'zip'
  if (startsWith(b, ascii('%PDF-'))) return { kind: 'pdf', mediaType: 'application/pdf' }
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mediaType: 'image/png' }
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: 'image', mediaType: 'image/jpeg' }
  if (startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a'))) return { kind: 'image', mediaType: 'image/gif' }
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)) return { kind: 'image', mediaType: 'image/webp' }
  return undefined
}

/** UTF-8 válido e sem byte nulo; devolve o texto sem BOM. */
function decodeText(b: Uint8Array): string | undefined {
  if (b.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    return undefined
  }
}

export function detect(name: string, bytes: Uint8Array): Detected {
  if (bytes.length === 0) throw new AttachmentError('unsupported', MESSAGES.empty)
  const ext = extensionOf(name)
  const sniff = sniffBinary(bytes)

  if (sniff === 'zip') {
    let pkg: 'xlsx' | 'other'
    try {
      pkg = inspectPackage(new ZipReader(bytes))
    } catch (err) {
      // macro/bomba é perigoso com qualquer extensão; zip quebrado só é "planilha corrompida" se disser ser xlsx
      if (err instanceof AttachmentError && (err.code === 'dangerous' || ext === 'xlsx')) throw err
      throw unsupported()
    }
    if (pkg !== 'xlsx' || ext !== 'xlsx') throw unsupported()
    return { kind: 'xlsx', mediaType: XLSX_MEDIA }
  }
  if (sniff) {
    const ok = sniff.kind === 'pdf' ? ext === 'pdf' : IMAGE_EXT[ext] === sniff.mediaType
    if (!ok) throw unsupported()
    return sniff
  }

  const textType = TEXT_EXT[ext]
  if (!textType) throw unsupported()
  const text = decodeText(bytes)
  if (text === undefined) {
    if (ext === 'csv') throw new AttachmentError('corrupt', MESSAGES.corrupt)
    throw new AttachmentError('unsupported', MESSAGES.textNotUtf8)
  }
  return { ...textType, text }
}
