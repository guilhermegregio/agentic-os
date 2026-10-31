/**
 * XML não confiável: só UTF-8, sem DTD e sem entidades declaradas. Um `<!DOCTYPE` ou
 * `<!ENTITY` em qualquer parte é recusado antes de o parser ver o texto; o parser
 * roda com entidades desligadas e só as 5 predefinidas + referências numéricas são
 * decodificadas aqui, à mão.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { corrupt, dangerous } from './errors.js'

const ARRAY_TAGS = new Set([
  'sheet', 'si', 'r', 't', 'row', 'c', 'mergeCell', 'Relationship', 'Override', 'Default', 'numFmt', 'xf',
])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  isArray: (name, _path, _leaf, isAttribute) => !isAttribute && ARRAY_TAGS.has(name),
})

const DTD_RE = /<!\s*(DOCTYPE|ENTITY)/i

/** Bytes → texto UTF-8, recusando DTD/entidade. Lança `corrupt` se não for UTF-8. */
export function xmlText(bytes: Uint8Array): string {
  // UTF-16 (BOM ou bytes nulos) escaparia da checagem de DTD: recusa
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe)) throw corrupt()
  if (bytes.includes(0)) throw corrupt()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    throw corrupt()
  }
  if (DTD_RE.test(text)) throw dangerous('XML com DOCTYPE ou entidade')
  return text
}

/** Árvore crua do fast-xml-parser. */
export type XmlNode = Record<string, unknown>

export function parseXml(bytes: Uint8Array): XmlNode {
  const text = xmlText(bytes)
  if (XMLValidator.validate(text) !== true) throw corrupt()
  try {
    return parser.parse(text) as XmlNode
  } catch {
    throw corrupt()
  }
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, ref: string) => {
    if (ref[0] === '#') {
      const cp = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    }
    return NAMED[ref] ?? m
  })
}

/** Texto de um nó (string ou objeto com `#text`), já decodificado. */
export function textOf(node: unknown): string {
  if (node === undefined || node === null) return ''
  if (typeof node === 'string') return decodeEntities(node)
  if (typeof node === 'number' || typeof node === 'boolean') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  const t = (node as XmlNode)['#text']
  return t === undefined ? '' : textOf(t)
}

/** Atributo decodificado (ou `undefined`). */
export function attr(node: unknown, name: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined
  const v = (node as XmlNode)[`@_${name}`]
  return v === undefined ? undefined : decodeEntities(String(v))
}

export function child(node: unknown, name: string): unknown {
  if (!node || typeof node !== 'object') return undefined
  return (node as XmlNode)[name]
}

export function children(node: unknown, name: string): unknown[] {
  const v = child(node, name)
  if (v === undefined || v === null) return []
  return Array.isArray(v) ? v : [v]
}
