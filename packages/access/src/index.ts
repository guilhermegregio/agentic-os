/**
 * `@agentic-os/access` — acesso por token com capacidades, genérico. O pacote não
 * conhece nenhum app: a lista de capacidades e os papéis são injetados por quem usa.
 *
 * API pública:
 *
 * - **Token** (`token.ts`): formato `<prefixo>_<id>_<segredo>` — id de 8 caracteres
 *   base32, segredo de 32 bytes em base64url. `generateToken`, `parseToken`,
 *   `tokenHint` (começo exibível), `hashSecret`/`verifySecret` (scrypt com sal por
 *   token, comparação com `timingSafeEqual`) e `safeEqual` (string fixa, tempo constante).
 *
 * - **Capacidades** (`capabilities.ts`): `defineCapabilities({ caps, roles, describe?,
 *   baseline?, roleOnly? })` gera os tipos (`typeof x.$cap`, `typeof x.$role`) e resolve
 *   papel → capacidades. `roles` aceita `'*'`, lista ou `{ except: [...] }`.
 *   `resolveGrant` valida uma criação (papel conhecido; avulso só com capacidades
 *   conhecidas, sem as `roleOnly`, com as `baseline` e pelo menos uma além delas) e
 *   lança `AccessError` com mensagem em pt-BR. `deniedMessage(cap)` → "Seu acesso não
 *   permite <describe[cap]>.".
 *
 * - **Store** (`store.ts`): `createTokenStore({ file, prefix?, capabilities?,
 *   touchDebounceMs? })` — JSON atômico (tmp + rename, 0600), relido quando outro
 *   processo o muda. `create({ name, capabilities?, role?, expiresAt?, createdBy? })`
 *   devolve `{ token, record }` (o token só aparece aqui; o store guarda sal + hash),
 *   `list()`, `get(id)`, `revoke(id, { by? })`, `verify(token, from?)` → record ou
 *   `null` e `check(token, from?)` → motivo (`invalid` | `revoked` | `expired`).
 *   Verificar atualiza `lastUsedAt`/`lastSeenFrom` com debounce. `writeJsonAtomic`.
 *
 * - **Middleware Hono** (`middleware.ts`): `accessMiddleware({ app, store,
 *   capabilities, loopbackRole, envToken?, envRole?, audit?, remoteAddress? })`. Lê
 *   `x-<app>-token` ou `?token=` e põe `c.get('principal')` = `{ id, name, role, caps,
 *   via: 'token' | 'loopback' | 'env', from }`. Loopback de verdade = socket em
 *   127.0.0.1/::1 **e** sem `X-Forwarded-For`, `Forwarded`, `X-Real-IP` nem
 *   `Tailscale-User-*`. `envToken` (legado) vale como admin (todas as capacidades).
 *   O retorno traz `requireCap(cap)` (401 sem principal, 403 sem a capacidade — pt-BR,
 *   com auditoria do negado), `requireAuth()`, `principal(c)`, `can(c, cap)`,
 *   `audit(c, action, …)`, `unauthorized(c)` e `forbidden(c, cap)`. Utilitários:
 *   `isTrueLoopback`, `hasProxyHeaders`, `deviceFromUserAgent`, `unauthorizedBody`.
 *
 * - **Auditoria** (`audit.ts`): `createAudit({ file })` → `log({ principalId, name,
 *   role?, action, target?, from?, ok, detail? })` (append JSONL, 0600) e `tail(n)`.
 *
 * - **Códigos de uso único** (`codes.ts`): `createOneTimeCodes({ ttlMs? })` →
 *   `issue(value)` / `redeem(code)` (só em memória; serve ao QR de acesso que vence).
 */
export * from './token.js'
export * from './capabilities.js'
export * from './store.js'
export * from './middleware.js'
export * from './audit.js'
export * from './codes.js'
