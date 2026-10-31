// Protótipo: os endpoints `/api/access/*` ainda não existem no server — só o mock responde.
import { post, request } from '~/lib/http'
import { audit, createMock, loginMock, revokeMock, tokens } from './mock'
import type { AccessToken, AuditEntry, CreatedToken, LoginResult, NewToken } from './types'

export const listTokens = () => request<AccessToken[]>('/api/access/tokens', () => tokens)
export const createToken = (input: NewToken) => post<CreatedToken>('/api/access/tokens', input, () => createMock(input))
export const revokeToken = (id: string) => post<AccessToken>(`/api/access/tokens/${id}/revoke`, {}, () => revokeMock(id))
export const listAudit = () => request<AuditEntry[]>('/api/access/audit', () => audit)
export const login = (secret: string) => post<LoginResult>('/api/access/login', { secret }, () => loginMock(secret))
