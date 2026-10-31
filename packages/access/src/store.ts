import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'
import { AccessError, type Capabilities } from './capabilities.js'
import { assertPrefix, generateToken, hashSecret, parseToken, tokenHint, verifySecret } from './token.js'

/** De onde veio um pedido: IP e um rótulo curto do aparelho. */
export interface ClientInfo {
  ip?: string
  device?: string
}

/** O que a API pode mostrar de um token. Nunca tem o segredo nem o hash. */
export interface TokenRecord {
  id: string
  name: string
  /** Começo exibível do token (`<prefixo>_<id>`). */
  hint: string
  /** Papel; sem papel = avulso (vale `capabilities`). */
  role?: string
  capabilities: string[]
  createdAt: string
  createdBy?: string
  expiresAt?: string
  lastUsedAt?: string
  lastSeenFrom?: ClientInfo
  revokedAt?: string
  revokedBy?: string
}

interface StoredRecord extends TokenRecord {
  salt: string
  hash: string
}

interface StoreFile {
  version: 1
  tokens: StoredRecord[]
}

export interface CreateTokenInput {
  name: string
  capabilities?: readonly string[]
  role?: string
  /** ISO 8601 ou `Date`. Sem validade = não vence. */
  expiresAt?: string | Date
  createdBy?: string
}

/** Resultado detalhado de `check`. `invalid` cobre formato errado, id desconhecido e segredo errado. */
export type TokenCheck =
  | { ok: true; record: TokenRecord }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'revoked' | 'expired'; record: TokenRecord }

export interface TokenStore {
  /** Cria o token. O `token` volta só aqui — o store guarda apenas sal + hash. */
  create(input: CreateTokenInput): Promise<{ token: string; record: TokenRecord }>
  /** Todos os tokens, inclusive revogados e vencidos, do mais novo ao mais velho. */
  list(): TokenRecord[]
  get(id: string): TokenRecord | null
  /** Revoga (idempotente). `null` se o id não existe. */
  revoke(id: string, opts?: { by?: string }): Promise<TokenRecord | null>
  /** Record se o token vale agora; senão `null`. Atualiza `lastUsedAt`/`lastSeenFrom` com debounce. */
  verify(token: string, from?: ClientInfo): Promise<TokenRecord | null>
  /** Como `verify`, mas diz por que não vale (revogado/vencido só depois de o segredo bater). */
  check(token: string, from?: ClientInfo): Promise<TokenCheck>
}

export interface TokenStoreOptions {
  /** Arquivo JSON do store (criado com 0600; o diretório com 0700). */
  file: string
  /** Prefixo dos tokens novos e o único aceito na verificação (default `tok`). */
  prefix?: string
  /** Se dado, `create` valida e resolve papel/capacidades por ele (e recusa o que não pode). */
  capabilities?: Capabilities<string, string>
  /** Intervalo mínimo entre gravações de `lastUsedAt` do mesmo token (default 60 s). */
  touchDebounceMs?: number
  /** Relógio (para testes). */
  now?: () => Date
}

const publicView = ({ salt: _s, hash: _h, ...rec }: StoredRecord): TokenRecord => structuredClone(rec)

/** Grava JSON de forma atômica: arquivo temporário 0600 no mesmo diretório + `rename`. */
export function writeJsonAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, file)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {
      /* já foi */
    }
    throw err
  }
}

/** Store de tokens num JSON local. Relê o arquivo quando outro processo (ex.: a CLI) o muda. */
export function createTokenStore(opts: TokenStoreOptions): TokenStore {
  const { file, capabilities } = opts
  const prefix = opts.prefix ?? 'tok'
  assertPrefix(prefix)
  const debounce = opts.touchDebounceMs ?? 60_000
  const now = opts.now ?? (() => new Date())

  let data: StoreFile = { version: 1, tokens: [] }
  let stamp = ''
  /** token já conferido → id. Só em memória, evita refazer o scrypt a cada pedido. */
  const verified = new Map<string, string>()

  const statStamp = () => {
    try {
      const s = statSync(file)
      return `${s.mtimeMs}:${s.size}:${s.ino}`
    } catch {
      return ''
    }
  }
  const load = () => {
    const s = statStamp()
    if (s === stamp) return
    stamp = s
    verified.clear()
    if (!s) {
      data = { version: 1, tokens: [] }
      return
    }
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoreFile>
    data = { version: 1, tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [] }
  }
  const save = () => {
    writeJsonAtomic(file, data)
    stamp = statStamp()
  }
  const find = (id: string) => data.tokens.find((t) => t.id === id)

  const touch = (rec: StoredRecord, from: ClientInfo | undefined) => {
    const at = now()
    const last = rec.lastUsedAt ? Date.parse(rec.lastUsedAt) : 0
    const fromChanged = !!from && (from.ip !== rec.lastSeenFrom?.ip || from.device !== rec.lastSeenFrom?.device)
    if (!fromChanged && at.getTime() - last < debounce) return
    rec.lastUsedAt = at.toISOString()
    if (from) rec.lastSeenFrom = { ...from }
    save()
  }

  const check = async (token: string, from?: ClientInfo): Promise<TokenCheck> => {
    const parsed = parseToken(token)
    if (!parsed || parsed.prefix !== prefix) return { ok: false, reason: 'invalid' }
    load()
    const rec = find(parsed.id)
    if (!rec) return { ok: false, reason: 'invalid' }
    if (verified.get(token) !== rec.id) {
      if (!(await verifySecret(parsed.secret, rec.salt, rec.hash))) return { ok: false, reason: 'invalid' }
      if (verified.size >= 1000) verified.clear()
      verified.set(token, rec.id)
    }
    // relê: o await do scrypt pode ter deixado outra escrita passar
    load()
    const cur = find(parsed.id)
    if (!cur || cur.hash !== rec.hash) return { ok: false, reason: 'invalid' }
    if (cur.revokedAt) return { ok: false, reason: 'revoked', record: publicView(cur) }
    if (cur.expiresAt && Date.parse(cur.expiresAt) <= now().getTime()) return { ok: false, reason: 'expired', record: publicView(cur) }
    touch(cur, from)
    return { ok: true, record: publicView(cur) }
  }

  const store: TokenStore = {
    async create(input) {
      const name = input.name?.trim()
      if (!name) throw new AccessError('invalid_input', 'Dê um nome ao acesso.')
      let role = input.role
      let caps = [...new Set(input.capabilities ?? [])]
      if (capabilities) {
        const resolved = capabilities.resolveGrant({ role, capabilities: caps })
        role = resolved.role
        caps = resolved.capabilities
      } else if (!role && !caps.length) throw new AccessError('invalid_input', 'Escolha um papel ou pelo menos uma capacidade.')
      let expiresAt: string | undefined
      if (input.expiresAt !== undefined) {
        const t = input.expiresAt instanceof Date ? input.expiresAt.getTime() : Date.parse(input.expiresAt)
        if (Number.isNaN(t)) throw new AccessError('invalid_input', 'Validade inválida.')
        expiresAt = new Date(t).toISOString()
      }
      load()
      let gen = generateToken(prefix)
      while (find(gen.id)) gen = generateToken(prefix)
      const { salt, hash } = await hashSecret(gen.secret)
      load()
      if (find(gen.id)) return store.create(input) // colisão rara durante o await: refaz
      const rec: StoredRecord = {
        id: gen.id,
        name,
        hint: tokenHint(prefix, gen.id),
        ...(role ? { role } : {}),
        capabilities: caps,
        createdAt: now().toISOString(),
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        salt,
        hash,
      }
      data.tokens.push(rec)
      save()
      return { token: gen.token, record: publicView(rec) }
    },
    list() {
      load()
      return data.tokens.map(publicView).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    get(id) {
      load()
      const rec = find(id)
      return rec ? publicView(rec) : null
    },
    async revoke(id, o) {
      load()
      const rec = find(id)
      if (!rec) return null
      if (!rec.revokedAt) {
        rec.revokedAt = now().toISOString()
        if (o?.by) rec.revokedBy = o.by
        save()
      }
      for (const [tok, tid] of verified) if (tid === id) verified.delete(tok)
      return publicView(rec)
    },
    async verify(token, from) {
      const r = await check(token, from)
      return r.ok ? r.record : null
    },
    check,
  }
  return store
}
