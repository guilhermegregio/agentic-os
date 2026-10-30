// Parse leve de fonte TS/TSX dos repos NXT: o suficiente para achar blocos, corpos de
// função, literais e chamadas — sem executar nada. Não é um parser de TS; os padrões
// lidos são os que os repos usam hoje, e cada uso tem teste com fixture.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Lê `<root>/<rel>`; `null` se não existe. */
export async function read(root: string, rel: string): Promise<string | null> {
  try {
    return await readFile(join(root, rel), 'utf8')
  } catch {
    return null
  }
}

export async function readJson<T = unknown>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}

const CLOSE: Record<string, string> = { '{': '}', '(': ')', '[': ']' }
const REGEX_PREV = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '\n', ''])

/**
 * Índice logo depois do fechamento do bloco que abre em `open` (`{`, `(` ou `[`),
 * pulando strings, templates, comentários e regex. `-1` se não fecha.
 */
export function blockEnd(src: string, open: number): number {
  const stack: string[] = []
  let prev = ''
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') {
      i = src.indexOf('\n', i)
      if (i < 0) return -1
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2) + 1
      if (i <= 0) return -1
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      i = skipString(src, i)
      if (i < 0) return -1
      prev = 'x'
      continue
    }
    if (c === '/' && REGEX_PREV.has(prev)) {
      i = skipRegex(src, i)
      if (i < 0) return -1
      prev = 'x'
      continue
    }
    if (c in CLOSE) stack.push(CLOSE[c])
    else if (c === ')' || c === '}' || c === ']') {
      if (stack.pop() !== c) return -1
      if (stack.length === 0) return i + 1
    }
    if (!/\s/.test(c)) prev = c
  }
  return -1
}

function skipString(src: string, i: number): number {
  const q = src[i]
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === '\\') j++
    else if (q === '`' && src[j] === '$' && src[j + 1] === '{') {
      const end = blockEnd(src, j + 1)
      if (end < 0) return -1
      j = end - 1
    } else if (src[j] === q) return j
  }
  return -1
}

function skipRegex(src: string, i: number): number {
  let inClass = false
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j]
    if (c === '\\') j++
    else if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (c === '/' && !inClass) return j
    else if (c === '\n') return i // não era regex: divisão
  }
  return i
}

/** Texto do bloco (com delimitadores) que abre no primeiro `open` a partir de `from`. */
export function blockAt(src: string, from: number, open: '{' | '(' | '[' = '{'): string | null {
  const start = src.indexOf(open, from)
  if (start < 0) return null
  const end = blockEnd(src, start)
  return end < 0 ? null : src.slice(start, end)
}

/** Corpo (`{...}`) de `function name(...)`, com parâmetros. `null` se não acha. */
export function fnBody(src: string, name: string): { params: string; body: string } | null {
  const m = new RegExp(`function\\s+${name}\\s*(?:<[^>]*>)?\\s*\\(`).exec(src)
  if (!m) return null
  const pStart = m.index + m[0].length - 1
  const pEnd = blockEnd(src, pStart)
  if (pEnd < 0) return null
  const open = bodyStart(src, pEnd)
  const end = open < 0 ? -1 : blockEnd(src, open)
  return end < 0 ? null : { params: src.slice(pStart + 1, pEnd - 1), body: src.slice(open, end) }
}

/**
 * Onde abre o corpo depois dos parâmetros, pulando a anotação de retorno: um `{`
 * logo depois de `:`, `|`, `&`, `<` ou `,` ainda é tipo (`): { a: string }[] {`); o
 * que vem depois de um tipo completo é o corpo.
 */
function bodyStart(src: string, from: number): number {
  let prev = ')'
  for (let i = from; i < src.length; i++) {
    const c = src[i]
    if (/\s/.test(c)) continue
    if (c === '{' && !':|&<,'.includes(prev)) return i
    if (c === '{' || c === '(' || c === '[') {
      const e = blockEnd(src, i)
      if (e < 0) return -1
      i = e - 1
      prev = '}'
      continue
    }
    prev = c
  }
  return -1
}

/**
 * Expressão inicial de `const name[: T] = <expr>`: o literal (`{}`/`[]`) ou a
 * chamada (`fn({...})`, com encadeamentos `.then(...)`) até o fim da instrução.
 */
export function constInit(src: string, name: string): string | null {
  const m = new RegExp(`(?:const|let|var)\\s+${name}\\b`).exec(src)
  if (!m) return null
  // pula a anotação de tipo até o `=` de topo (tipos podem ter `<...>` e `{}`)
  let i = m.index + m[0].length
  for (; i < src.length; i++) {
    const c = src[i]
    if (c === '=' && src[i + 1] !== '>' && src[i + 1] !== '=') break
    if (c in CLOSE) {
      const e = blockEnd(src, i)
      if (e < 0) return null
      i = e - 1
    }
  }
  let j = i + 1
  while (/\s/.test(src[j])) j++
  // até o `;` de topo (ou fim da linha sem continuação)
  let k = j
  for (; k < src.length; k++) {
    const c = src[k]
    if (c === ';') break
    if (c === '"' || c === "'" || c === '`') {
      k = skipString(src, k)
      if (k < 0) return null
      continue
    }
    if (c in CLOSE) {
      const e = blockEnd(src, k)
      if (e < 0) return null
      k = e - 1
      continue
    }
    if (c === '\n') {
      const rest = src.slice(k + 1).trimStart()
      if (!rest.startsWith('.') && !rest.startsWith('?') && !rest.startsWith(':')) break
    }
  }
  return src.slice(j, k).trim()
}

/** Itens separados por vírgula no nível de topo de um bloco (`{a, b: f(x, y)}` → `a`, `b: f(x, y)`). */
export function splitTop(block: string): string[] {
  const inner = block.slice(1, -1)
  const out: string[] = []
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (c === '"' || c === "'" || c === '`') i = skipString(inner, i)
    else if (c in CLOSE) i = blockEnd(inner, i) - 1
    else if (c === ',') {
      out.push(inner.slice(start, i))
      start = i + 1
    }
    if (i < 0) break
  }
  out.push(inner.slice(start))
  return out.map((s) => s.replace(/\/\/.*$/gm, '').trim()).filter(Boolean)
}

/** Literais de string simples (`'x'` ou `"x"`) num trecho, na ordem. */
export function strings(text: string): string[] {
  return [...text.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1] ?? m[2])
}

/** Chave → valor de string de um objeto literal plano (`{ a: 'x', "b-c": "y" }`). */
export function stringMap(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/(?:^|[{,\s])(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*(?:'([^']*)'|"([^"]*)")/g)) {
    out[m[1] ?? m[2] ?? m[3]] = m[4] ?? m[5]
  }
  return out
}

/** Objeto literal de dois níveis com strings (`{ campo: { valor: 'rótulo' } }`). */
export function stringMap2(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {}
  const re = /(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*\{/g
  const inner = text.slice(1)
  let m: RegExpExecArray | null
  while ((m = re.exec(inner))) {
    const open = m.index + m[0].length - 1
    const end = blockEnd(inner, open)
    if (end < 0) break
    out[m[1] ?? m[2] ?? m[3]] = stringMap(inner.slice(open, end))
    re.lastIndex = end
  }
  return out
}

/** `import { a, b as c } from 'x'` → nome local → { módulo, nome importado }. */
export function imports(src: string): Map<string, { from: string; name: string }> {
  const out = new Map<string, { from: string; name: string }>()
  for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    for (const part of m[1].split(',')) {
      const p = part.trim().replace(/^type\s+/, '')
      if (!p) continue
      const [name, local] = p.split(/\s+as\s+/)
      out.set((local ?? name).trim(), { from: m[2], name: name.trim() })
    }
  }
  return out
}

/** Frontmatter YAML simples (`chave: valor` de uma linha) de um markdown. */
export function frontmatter(md: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---/.exec(md)
  if (!m) return {}
  const out: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].replace(/^['"]|['"]$/g, '').trim()
  }
  return out
}
