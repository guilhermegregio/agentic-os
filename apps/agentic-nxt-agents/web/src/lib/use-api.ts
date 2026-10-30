import { useCallback, useEffect, useState } from 'react'

/** Carrega `fn()` ao montar e quando `deps` mudam. Sem cache: o protótipo não precisa. */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const load = useCallback(fn, deps)

  const reload = useCallback(() => {
    setLoading(true)
    load()
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }, [load])

  useEffect(reload, [reload])
  return { data, error, loading, reload, setData }
}
