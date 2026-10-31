import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto'

/**
 * Formato do token: `<prefixo>_<id>_<segredo>`.
 * - prefixo: `[a-z0-9]+` (escolhido pelo app, ex.: `tok`);
 * - id: 8 caracteres base32 minúsculo (`a-z2-7`), público, chave do record;
 * - segredo: 32 bytes aleatórios em base64url (43 caracteres), nunca guardado.
 */
export interface ParsedToken {
  prefix: string
  id: string
  secret: string
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'
const TOKEN_RE = /^([a-z0-9]+)_([a-z2-7]{8})_([A-Za-z0-9_-]{43})$/
const PREFIX_RE = /^[a-z0-9]+$/

/** Parâmetros do scrypt (N=2^14, r=8, p=1 → ~16 MiB, dezenas de ms). */
const SCRYPT: ScryptOptions = { N: 1 << 14, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const KEYLEN = 32

export function assertPrefix(prefix: string): void {
  if (!PREFIX_RE.test(prefix)) throw new Error(`prefixo de token inválido: "${prefix}" (use só a-z e 0-9)`)
}

/** Id curto: 8 caracteres base32 (40 bits). */
export function newTokenId(): string {
  const bytes = randomBytes(8)
  let out = ''
  for (const b of bytes) out += BASE32[b & 31]
  return out
}

/** Gera um token novo com o id dado (ou um id novo). */
export function generateToken(prefix: string, id: string = newTokenId()): { token: string; id: string; secret: string } {
  assertPrefix(prefix)
  const secret = randomBytes(32).toString('base64url')
  return { token: `${prefix}_${id}_${secret}`, id, secret }
}

/** Separa as partes do token; `null` se o formato não bate. */
export function parseToken(token: string | undefined | null): ParsedToken | null {
  if (!token) return null
  const m = TOKEN_RE.exec(token.trim())
  return m ? { prefix: m[1], id: m[2], secret: m[3] } : null
}

/** Começo exibível do token (`<prefixo>_<id>`), seguro para listar. */
export const tokenHint = (prefix: string, id: string): string => `${prefix}_${id}`

const scrypt = (secret: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => scryptCb(secret, salt, KEYLEN, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))))

/** Hash do segredo com sal aleatório por token. Os dois saem em base64url. */
export async function hashSecret(secret: string): Promise<{ salt: string; hash: string }> {
  const salt = randomBytes(16)
  const key = await scrypt(secret, salt)
  return { salt: salt.toString('base64url'), hash: key.toString('base64url') }
}

/** Confere o segredo contra o hash em tempo constante. */
export async function verifySecret(secret: string, salt: string, hash: string): Promise<boolean> {
  const expected = Buffer.from(hash, 'base64url')
  const got = await scrypt(secret, Buffer.from(salt, 'base64url'))
  return expected.length === got.length && timingSafeEqual(expected, got)
}

/** Compara duas strings em tempo constante (para tokens fixos, como o do ambiente). */
export function safeEqual(given: string | undefined | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
