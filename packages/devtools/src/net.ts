import { createConnection } from 'node:net'

/** Um `port` responde? (300ms) — para saber se o protótipo está no ar. */
export function portUp(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createConnection({ port, host })
    const done = (v: boolean) => {
      s.destroy()
      resolve(v)
    }
    s.setTimeout(300)
    s.once('connect', () => done(true))
    s.once('timeout', () => done(false))
    s.once('error', () => done(false))
  })
}
