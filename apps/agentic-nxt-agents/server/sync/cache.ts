/**
 * Cache curto em memória: as checagens e as perguntas leem 3 repos (com extração por
 * `tsx`), então a mesma chave dentro do TTL reaproveita a promessa — inclusive a que
 * ainda está rodando. Promessa rejeitada sai do cache.
 */
export function ttlCache(ttlMs: number) {
  const entries = new Map<string, { at: number; value: Promise<unknown> }>()
  return {
    get<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const hit = entries.get(key)
      if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>
      const value = fn()
      entries.set(key, { at: Date.now(), value })
      value.catch(() => entries.get(key)?.value === value && entries.delete(key))
      return value
    },
    clear() {
      entries.clear()
    },
  }
}

export type TtlCache = ReturnType<typeof ttlCache>
