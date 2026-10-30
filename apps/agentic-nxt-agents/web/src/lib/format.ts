export const ago = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `${s}s atrás`
  if (s < 3600) return `${Math.round(s / 60)} min atrás`
  if (s < 86400) return `${Math.round(s / 3600)} h atrás`
  return `${Math.round(s / 86400)} d atrás`
}

export const pct = (n: number) => `${Math.round(n * 100)}%`

export const ms = (n: number) => (n < 1000 ? `${n} ms` : n < 60000 ? `${(n / 1000).toFixed(1)} s` : `${Math.floor(n / 60000)}m${Math.round((n % 60000) / 1000)}s`)

export const usd = (n?: number) => (n == null ? '—' : `US$ ${n.toFixed(3)}`)

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
