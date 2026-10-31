import { randomBytes, createHash } from 'node:crypto'

export type RedeemResult<T> = { ok: true; value: T } | { ok: false; reason: 'unknown' | 'used' | 'expired' }

export interface OneTimeCodes<T> {
  /** Emite um código de uso único para `value`. */
  issue(value: T): { code: string; expiresAt: string }
  /** Troca o código pelo valor uma única vez; depois disso, ou vencido, recusa com o motivo. */
  redeem(code: string): RedeemResult<T>
}

/**
 * Códigos de uso único que vencem (ex.: o QR de acesso, 10 min). Ficam **só em
 * memória** (indexados pelo sha256 do código): reiniciar o servidor invalida todos.
 * Um código usado ou vencido é lembrado até `2 × ttl` para responder o motivo certo.
 */
export function createOneTimeCodes<T>(opts: { ttlMs?: number; now?: () => number } = {}): OneTimeCodes<T> {
  const ttl = opts.ttlMs ?? 10 * 60_000
  const now = opts.now ?? Date.now
  const items = new Map<string, { value?: T; expiresAt: number; used: boolean }>()
  const key = (code: string) => createHash('sha256').update(code).digest('hex')
  const sweep = () => {
    const t = now()
    for (const [k, v] of items) if (t > v.expiresAt + ttl) items.delete(k)
  }
  return {
    issue(value) {
      sweep()
      const code = randomBytes(24).toString('base64url')
      const expiresAt = now() + ttl
      items.set(key(code), { value, expiresAt, used: false })
      return { code, expiresAt: new Date(expiresAt).toISOString() }
    },
    redeem(code) {
      sweep()
      const item = items.get(key(code))
      if (!item) return { ok: false, reason: 'unknown' }
      if (item.used) return { ok: false, reason: 'used' }
      if (now() > item.expiresAt) {
        item.value = undefined
        return { ok: false, reason: 'expired' }
      }
      const value = item.value as T
      item.used = true
      item.value = undefined
      return { ok: true, value }
    },
  }
}
