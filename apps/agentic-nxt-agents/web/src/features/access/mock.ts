import { CAPABILITIES, ROLE_CAPS, type Capability, type Role } from '~/lib/access'
import type { AccessToken, AuditEntry, CreatedToken, LoginResult, NewToken } from './types'

/** QR de uso único do mock (o real fica só na memória do server). */
const QR_TTL_MS = 10 * 60_000
const qrCodes = new Map<string, { secret: string; name: string; issuedAt: number; used: boolean }>()

const min = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()

/** Endereço do agentic·nxt na tailnet (o QR aponta para cá). */
export const TAILNET_URL = 'https://gregio-asus.tail4c2e.ts.net'

export const tokens: AccessToken[] = [
  { id: 'tk-01', name: 'Guilherme · notebook', role: 'admin', caps: ROLE_CAPS.admin, createdAt: min(60 * 24 * 30), createdBy: 'instalação', lastUsedAt: min(2), lastFrom: { device: 'gregio-asus', ip: '100.88.12.4', kind: 'computador' }, prefix: 'nxtag_7QK2' },
  { id: 'tk-02', name: 'Guilherme · celular', role: 'admin', caps: ROLE_CAPS.admin, createdAt: min(60 * 24 * 12), createdBy: 'Guilherme', lastUsedAt: min(55), lastFrom: { device: 'iphone-gregio', ip: '100.88.12.9', kind: 'celular' }, prefix: 'nxtag_M4XD' },
  { id: 'tk-03', name: 'Rafa', role: 'operador', caps: ROLE_CAPS.operador, createdAt: min(60 * 24 * 9), createdBy: 'Guilherme', lastUsedAt: min(18), lastFrom: { device: 'rafa-mbp', ip: '100.88.40.2', kind: 'computador' }, prefix: 'nxtag_R8FA' },
  { id: 'tk-04', name: 'Coach Ana', role: 'validador', caps: ROLE_CAPS.validador, createdAt: min(60 * 24 * 7), createdBy: 'Guilherme', expiresAt: days(23), lastUsedAt: min(60 * 20), lastFrom: { device: 'pixel-ana', ip: '100.88.51.7', kind: 'celular' }, prefix: 'nxtag_A2NA' },
  { id: 'tk-05', name: 'Diretoria', role: 'leitura', caps: ROLE_CAPS.leitura, createdAt: min(60 * 24 * 20), createdBy: 'Guilherme', lastUsedAt: min(60 * 24 * 5), lastFrom: { device: 'ipad-diretoria', ip: '100.88.60.3', kind: 'tablet' }, prefix: 'nxtag_D1RT' },
  { id: 'tk-06', name: 'Coach Beto (teste de corrida)', role: null, caps: ['ver', 'lab:script', 'feedback', 'trabalhos:criar'], createdAt: min(60 * 3), createdBy: 'Guilherme', expiresAt: days(7), prefix: 'nxtag_B3TO' },
  { id: 'tk-08', name: 'Coach Léo (avaliação de agosto)', role: 'validador', caps: ROLE_CAPS.validador, createdAt: min(60 * 24 * 70), createdBy: 'Guilherme', expiresAt: days(-40), lastUsedAt: min(60 * 24 * 45), lastFrom: { device: 'iphone-leo', ip: '100.88.72.5', kind: 'celular' }, prefix: 'nxtag_L3OV' },
  { id: 'tk-07', name: 'Estagiário', role: 'validador', caps: ROLE_CAPS.validador, createdAt: min(60 * 24 * 40), createdBy: 'Guilherme', revokedAt: min(60 * 24 * 3), revokedBy: 'Guilherme', lastUsedAt: min(60 * 24 * 4), lastFrom: { device: 'moto-g-estag', ip: '100.88.70.11', kind: 'celular' }, prefix: 'nxtag_E5TG' },
]

export const audit: AuditEntry[] = [
  { id: 'a-01', at: min(2), who: 'Guilherme · notebook', role: 'admin', what: 'entrou pelo token', kind: 'entrar', from: { device: 'gregio-asus', ip: '100.88.12.4' } },
  { id: 'a-02', at: min(18), who: 'Rafa', role: 'operador', what: 'tentou publicar w-010 — negado (operador não publica)', kind: 'negado', target: 'w-010', from: { device: 'rafa-mbp', ip: '100.88.40.2' } },
  { id: 'a-03', at: min(25), who: 'Rafa', role: 'operador', what: 'mandou mensagem ao assistente em w-014', kind: 'trabalho', target: 'w-014', from: { device: 'rafa-mbp', ip: '100.88.40.2' } },
  { id: 'a-04', at: min(55), who: 'Guilherme · celular', role: 'admin', what: 'validou w-012 → pronto p/ produção', kind: 'trabalho', target: 'w-012', from: { device: 'iphone-gregio', ip: '100.88.12.9' } },
  { id: 'a-05', at: min(60 * 3), who: 'Guilherme · notebook', role: 'admin', what: 'criou o acesso “Coach Beto (teste de corrida)” (avulso, 7 dias)', kind: 'acessos', target: 'tk-06', from: { device: 'gregio-asus', ip: '100.88.12.4' } },
  { id: 'a-06', at: min(60 * 6), who: 'Guilherme · notebook', role: 'admin', what: 'publicou w-008 (mastra + app) — receita ok em 4m12s', kind: 'publicar', target: 'w-008', from: { device: 'gregio-asus', ip: '100.88.12.4' } },
  { id: 'a-07', at: min(60 * 20), who: 'Coach Ana', role: 'validador', what: 'deu feedback em run-0412 (3 exercícios)', kind: 'gerar', target: 'run-0412', from: { device: 'pixel-ana', ip: '100.88.51.7' } },
  { id: 'a-08', at: min(60 * 21), who: 'Coach Ana', role: 'validador', what: 'gerou treino pelo script (Musculação, S2)', kind: 'gerar', target: 'run-0412', from: { device: 'pixel-ana', ip: '100.88.51.7' } },
  { id: 'a-09', at: min(60 * 24 * 3), who: 'Guilherme · notebook', role: 'admin', what: 'revogou o acesso “Estagiário”', kind: 'acessos', target: 'tk-07', from: { device: 'gregio-asus', ip: '100.88.12.4' } },
  { id: 'a-10', at: min(60 * 24 * 3 + 30), who: 'Estagiário', role: 'validador', what: 'tentou abrir Acessos — negado', kind: 'negado', from: { device: 'moto-g-estag', ip: '100.88.70.11' } },
  { id: 'a-11', at: min(60 * 24 * 5), who: 'Diretoria', role: 'leitura', what: 'entrou pelo QR', kind: 'entrar', from: { device: 'ipad-diretoria', ip: '100.88.60.3' } },
]

const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const randomSecret = () => `nxtag_${Array.from(crypto.getRandomValues(new Uint8Array(28)), (b) => B32[b % B32.length]).join('')}`

export function createMock(input: NewToken): CreatedToken {
  const secret = randomSecret()
  const caps: Capability[] = input.role ? ROLE_CAPS[input.role] : CAPABILITIES.filter((c) => c === 'ver' || input.caps.includes(c))
  const token: AccessToken = {
    id: `tk-${String(tokens.length + 1).padStart(2, '0')}`,
    name: input.name,
    role: input.role,
    caps,
    createdAt: new Date().toISOString(),
    createdBy: 'Guilherme',
    expiresAt: input.expiresInDays ? days(input.expiresInDays) : undefined,
    prefix: secret.slice(0, 10),
  }
  tokens.unshift(token)
  audit.unshift({ id: `a-${Date.now()}`, at: token.createdAt, who: 'Guilherme · notebook', role: 'admin', what: `criou o acesso “${token.name}”`, kind: 'acessos', target: token.id, from: { device: 'gregio-asus', ip: '100.88.12.4' } })
  const code = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => B32[b % B32.length]).join('')
  qrCodes.set(code, { secret, name: token.name, issuedAt: Date.now(), used: false })
  return { token, secret, url: `${TAILNET_URL}/entrar#qr=${code}`, qrExpiresAt: new Date(Date.now() + QR_TTL_MS).toISOString() }
}

/** Troca o código do QR pelo token, uma vez, até 10 min depois de criado. */
export function redeemMock(code: string): { token: string; name: string } | null {
  const q = qrCodes.get(code)
  if (!q || q.used || Date.now() - q.issuedAt > QR_TTL_MS) return null
  q.used = true
  return { token: q.secret, name: q.name }
}

export function revokeMock(id: string): AccessToken {
  const t = tokens.find((x) => x.id === id) ?? tokens[0]
  t.revokedAt = new Date().toISOString()
  t.revokedBy = 'Guilherme'
  audit.unshift({ id: `a-${Date.now()}`, at: t.revokedAt, who: 'Guilherme · notebook', role: 'admin', what: `revogou o acesso “${t.name}”`, kind: 'acessos', target: t.id, from: { device: 'gregio-asus', ip: '100.88.12.4' } })
  return t
}

/** Tokens de exemplo do mock: um por papel + os dois erros. */
export const SAMPLE_TOKENS: { label: string; value: string }[] = [
  { label: 'admin', value: 'nxtag_7QK2ADMINEXEMPLO000000000000' },
  { label: 'operador', value: 'nxtag_R8FAOPERADOREXEMPLO0000000000' },
  { label: 'validador', value: 'nxtag_A2NAVALIDADOREXEMPLO000000000' },
  { label: 'leitura', value: 'nxtag_D1RTLEITURAEXEMPLO0000000000' },
  { label: 'inválido', value: 'nxtag_XXXXNAOEXISTE' },
  { label: 'revogado', value: 'nxtag_E5TGREVOGADOEXEMPLO000000000' },
  { label: 'vencido', value: 'nxtag_L3OVVENCIDOEXEMPLO0000000000' },
]

export function loginMock(secret: string): LoginResult {
  const s = secret.trim()
  const t = tokens.find((x) => s.startsWith(x.prefix))
  if (!t || !/^nxtag_[A-Z0-9]{20,}$/.test(s))
    return { ok: false, reason: 'invalido', detail: 'Esse token não existe. Confira se copiou inteiro — ele começa com nxtag_ e tem 34 caracteres.' }
  if (t.revokedAt)
    return { ok: false, reason: 'revogado', detail: `Esse acesso (“${t.name}”) foi revogado por ${t.revokedBy} em ${new Date(t.revokedAt).toLocaleDateString('pt-BR')}. Peça um novo ao admin.` }
  if (t.expiresAt && Date.parse(t.expiresAt) < Date.now())
    return { ok: false, reason: 'expirado', detail: `Esse acesso (“${t.name}”) venceu em ${new Date(t.expiresAt).toLocaleDateString('pt-BR')}. Peça um novo ao admin.` }
  const role: Role | null = t.role
  return { ok: true, token: s, principal: { id: t.id, name: t.name, role, caps: t.caps, via: 'token', device: t.lastFrom?.device ?? null, ip: t.lastFrom?.ip ?? null } }
}
