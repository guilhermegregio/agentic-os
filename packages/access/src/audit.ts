import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ClientInfo } from './store.js'

/** Uma linha da auditoria. `ok: false` = tentativa negada ou ação que falhou. */
export interface AuditEntry {
  at: string
  /** Id do token, `loopback`, `env` ou `null` (pedido sem acesso). */
  principalId: string | null
  name: string | null
  role?: string | null
  action: string
  target?: string | null
  from?: ClientInfo | null
  ok: boolean
  /** Detalhe livre (ex.: capacidade que faltou, passo de uma publicação). */
  detail?: Record<string, unknown>
}

export type AuditInput = Omit<AuditEntry, 'at'> & { at?: string }

export interface Audit {
  /** Acrescenta uma linha JSONL (arquivo 0600). Devolve a linha gravada. */
  log(entry: AuditInput): AuditEntry
  /** As últimas `n` linhas, da mais velha para a mais nova. Linhas corrompidas são puladas. */
  tail(n?: number): AuditEntry[]
}

export function createAudit(opts: { file: string; now?: () => Date }): Audit {
  const { file } = opts
  const now = opts.now ?? (() => new Date())
  return {
    log(input) {
      const entry: AuditEntry = { ...input, at: input.at ?? now().toISOString() }
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 })
      return entry
    },
    tail(n = 100) {
      let raw: string
      try {
        raw = readFileSync(file, 'utf8')
      } catch {
        return []
      }
      const out: AuditEntry[] = []
      const lines = raw.split('\n')
      for (let i = lines.length - 1; i >= 0 && out.length < n; i--) {
        const line = lines[i].trim()
        if (!line) continue
        try {
          out.push(JSON.parse(line) as AuditEntry)
        } catch {
          /* linha quebrada (escrita interrompida): pula */
        }
      }
      return out.reverse()
    },
  }
}
