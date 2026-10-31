/**
 * CLI de acessos (bootstrap do primeiro admin e manutenção pelo terminal). Escreve no
 * mesmo store do servidor (`DATA_DIR/access/tokens.json`); o servidor relê o arquivo
 * quando ele muda, então a revogação vale no próximo pedido sem reiniciar.
 *
 *   pnpm nx run agentic-nxt-agents:access -- create --role admin --name "Gregio · notebook" [--days 30]
 *   pnpm nx run agentic-nxt-agents:access -- create --cap lab:script --cap feedback --name "…"
 *   pnpm nx run agentic-nxt-agents:access -- list
 *   pnpm nx run agentic-nxt-agents:access -- revoke <id>
 *
 * O token aparece uma única vez, na criação.
 */
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { AccessError, createAudit, createTokenStore, type TokenRecord } from '@agentic-os/access'
import { loadConfig, loadEnvFile } from '../boot/config.js'
import { accessPaths } from './access.js'
import { CAPS, TOKEN_PREFIX } from './caps.js'

const USAGE = `uso:
  access create (--role <${CAPS.roles.join('|')}> | --cap <capacidade> [--cap …]) --name "<nome>" [--days <n>]
  access list
  access revoke <id>`

export interface CliIo {
  out: (line: string) => void
  err: (line: string) => void
}

const fmt = (r: TokenRecord) => {
  const state = r.revokedAt ? `revogado em ${r.revokedAt}${r.revokedBy ? ` por ${r.revokedBy}` : ''}` : r.expiresAt && Date.parse(r.expiresAt) <= Date.now() ? `vencido em ${r.expiresAt}` : 'ativo'
  const grant = r.role ?? `avulso (${r.capabilities.length}: ${r.capabilities.join(', ')})`
  const used = r.lastUsedAt ? `último uso ${r.lastUsedAt}${r.lastSeenFrom?.device ? ` · ${r.lastSeenFrom.device}` : ''}${r.lastSeenFrom?.ip ? ` · ${r.lastSeenFrom.ip}` : ''}` : 'nunca usado'
  return `${r.id}  ${r.hint}…  ${r.name}  [${grant}]  ${state}  ${used}${r.expiresAt ? `  validade ${r.expiresAt}` : ''}`
}

/** Roda a CLI sobre o store em `dataDir`. Devolve o código de saída. */
export async function runCli(argv: string[], dataDir: string, io: CliIo = { out: console.log, err: console.error }): Promise<number> {
  const paths = accessPaths(dataDir)
  const store = createTokenStore({ file: paths.tokens, prefix: TOKEN_PREFIX, capabilities: CAPS })
  const audit = createAudit({ file: paths.audit })
  const by = `cli:${process.env.USER ?? 'terminal'}`
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { role: { type: 'string' }, cap: { type: 'string', multiple: true }, name: { type: 'string' }, days: { type: 'string' } },
    })
  } catch (e) {
    io.err(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`)
    return 2
  }
  const [cmd, ...rest] = parsed.positionals
  const v = parsed.values
  try {
    switch (cmd) {
      case 'create': {
        const days = v.days !== undefined ? Number(v.days) : undefined
        if (days !== undefined && (!Number.isFinite(days) || days <= 0)) throw new AccessError('invalid_input', '--days precisa ser um número maior que zero.')
        const { token, record } = await store.create({
          name: v.name ?? '',
          ...(v.role ? { role: v.role } : {}),
          ...(v.cap?.length ? { capabilities: v.cap } : {}),
          ...(days ? { expiresAt: new Date(Date.now() + days * 86_400_000) } : {}),
          createdBy: by,
        })
        audit.log({ principalId: 'cli', name: by, action: 'access.create', target: record.id, ok: true, detail: { name: record.name, role: record.role ?? null, capabilities: record.capabilities, via: 'cli' } })
        io.out(fmt(record))
        io.out('')
        io.out(token)
        io.out('')
        io.out('Copie agora. Este token aparece só esta vez.')
        return 0
      }
      case 'list': {
        const all = store.list()
        if (!all.length) io.out('nenhum token cadastrado')
        for (const r of all) io.out(fmt(r))
        return 0
      }
      case 'revoke': {
        const id = rest[0]
        if (!id) throw new AccessError('invalid_input', 'Diga o id do token a revogar.')
        const rec = await store.revoke(id, { by })
        if (!rec) {
          io.err(`acesso ${id} não encontrado`)
          return 1
        }
        audit.log({ principalId: 'cli', name: by, action: 'access.revoke', target: id, ok: true, detail: { name: rec.name, via: 'cli' } })
        io.out(fmt(rec))
        return 0
      }
      default:
        io.err(USAGE)
        return 2
    }
  } catch (e) {
    if (e instanceof AccessError) {
      io.err(e.message)
      return 1
    }
    throw e
  }
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isMain) {
  loadEnvFile()
  const cfg = loadConfig()
  runCli(process.argv.slice(2), cfg.dataDir).then((code) => process.exit(code))
}
