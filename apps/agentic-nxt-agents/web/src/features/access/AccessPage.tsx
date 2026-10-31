import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { NoAccess, RoleBadge, useCan } from '~/components/access'
import { Badge, Btn, Card, Empty, Field, inputCls, Loading, PageHeader, Tabs, type Tone } from '~/components/ui'
import { ADMIN_ONLY, CAP_LABEL, CAPABILITIES, ROLE_CAPS, ROLE_META, ROLES, type Capability, type Role } from '~/lib/access'
import { ago, cx } from '~/lib/format'
import { useApi } from '~/lib/use-api'
import { createToken, listAudit, listTokens, revokeToken } from './api'
import { Qr } from './Qr'
import type { AccessToken, AuditEntry, CreatedToken } from './types'

type Tab = 'tokens' | 'auditoria'

export function AccessPage() {
  const can = useCan()
  // sem a capacidade nem chama a API (que responderia 403): só a tela com o motivo
  if (!can('acessos:gerenciar')) return <NoAccess cap="acessos:gerenciar" what="Acessos" />
  return <AccessAdmin />
}

function Failed({ error }: { error: string }) {
  return <div className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5 text-[15px] text-bad">✕ {error}</div>
}

function AccessAdmin() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'tokens'
  const tokens = useApi(listTokens)
  const audit = useApi(listAudit, [tab])
  const [creating, setCreating] = useState(false)
  const active = (tokens.data ?? []).filter((t) => !t.revokedAt)

  return (
    <>
      <PageHeader
        title="Acessos"
        subtitle="Quem pode abrir o agentic·nxt. Cada pessoa tem um token com um papel; só funciona de dentro da tailnet (Tailscale)."
        actions={
          <Btn variant="primary" onClick={() => setCreating(true)}>
            + novo acesso
          </Btn>
        }
      />
      <Tabs<Tab>
        className="mb-4"
        value={tab}
        onChange={(t) => setParams({ tab: t })}
        items={[
          { value: 'tokens', label: `Tokens (${active.length} ativos)` },
          { value: 'auditoria', label: 'Auditoria' },
        ]}
      />
      {tab === 'tokens' && (tokens.data ? <TokenList tokens={tokens.data} onChange={tokens.reload} /> : tokens.error ? <Failed error={tokens.error} /> : <Loading />)}
      {tab === 'auditoria' && (audit.data ? <AuditList entries={audit.data} /> : audit.error ? <Failed error={audit.error} /> : <Loading />)}
      {creating && (
        <CreateDialog
          onClose={() => {
            setCreating(false)
            tokens.reload()
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Lista de tokens

const kindIcon = { celular: '📱', computador: '💻', tablet: '▭' } as const

/** "há 3 d" (o contrato pede "revogado há …"). */
const since = (iso: string) => `há ${ago(iso).replace(/ atrás$/, '')}`

function expiresText(t: AccessToken) {
  if (t.revokedAt) return `revogado ${since(t.revokedAt)}`
  if (!t.expiresAt) return 'sem validade'
  const ms = new Date(t.expiresAt).getTime() - Date.now()
  if (ms <= 0) return `venceu ${since(t.expiresAt)}`
  return `vence em ${Math.ceil(ms / 86_400_000)} dia(s)`
}

const isExpired = (t: AccessToken) => !!t.expiresAt && Date.parse(t.expiresAt) <= Date.now()

function RoleCell({ t }: { t: AccessToken }) {
  return t.role ? (
    <RoleBadge role={t.role} />
  ) : (
    <span title={t.caps.map((c) => CAP_LABEL[c]).join(', ')}>
      <RoleBadge role={null} caps={t.caps.length} />
    </span>
  )
}

function TokenList({ tokens, onChange }: { tokens: AccessToken[]; onChange: () => void }) {
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const revoke = async (id: string) => {
    setBusy(true)
    setError(null)
    try {
      await revokeToken(id)
      setConfirm(null)
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const confirmBox = (t: AccessToken) => (
    <div className="mt-2 rounded-md border border-bad/40 bg-bad/10 p-3 text-[15px]">
      <b className="text-bad">Revogar “{t.name}”?</b> Quem estiver usando este token sai na hora e não entra mais. Não dá para desfazer — se precisar, crie outro.
      {error && <div className="mt-1 text-[13px] text-bad">✕ {error}</div>}
      <div className="mt-2 flex gap-2">
        <Btn size="sm" onClick={() => setConfirm(null)}>
          cancelar
        </Btn>
        <Btn size="sm" variant="danger" disabled={busy} onClick={() => void revoke(t.id)}>
          {busy ? 'revogando…' : 'revogar agora'}
        </Btn>
      </div>
    </div>
  )

  return (
    <Card pad={false} title="Tokens">
      {/* desktop: tabela */}
      <table className="w-full text-[15px] max-md:hidden">
        <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-4 py-2 font-medium">nome</th>
            <th className="px-2 py-2 font-medium">papel</th>
            <th className="px-2 py-2 font-medium">último uso</th>
            <th className="px-2 py-2 font-medium">de onde</th>
            <th className="px-2 py-2 font-medium">validade</th>
            <th className="px-4 py-2 text-right font-medium" />
          </tr>
        </thead>
        <tbody>
          {tokens.map((t) => (
            <tr key={t.id} className={cx('border-b border-border/60 align-top last:border-0', t.revokedAt && 'opacity-55')}>
              <td className="px-4 py-3">
                <div className="font-medium">{t.name}</div>
                <div className="font-mono text-[12px] text-muted-foreground">
                  {t.prefix}… · criado por {t.createdBy} {ago(t.createdAt)}
                </div>
                {confirm === t.id && confirmBox(t)}
              </td>
              <td className="px-2 py-3">
                <RoleCell t={t} />
              </td>
              <td className="px-2 py-3 text-[13px] text-muted-foreground">{t.lastUsedAt ? ago(t.lastUsedAt) : 'nunca usado'}</td>
              <td className="px-2 py-3 text-[13px]">
                {t.lastFrom ? (
                  <>
                    <div>
                      {kindIcon[t.lastFrom.kind]} {t.lastFrom.device}
                    </div>
                    <div className="font-mono text-[12px] text-muted-foreground">{t.lastFrom.ip} · tailnet</div>
                  </>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className={cx('px-2 py-3 text-[13px]', t.revokedAt || isExpired(t) ? 'text-bad' : t.expiresAt ? 'text-warn' : 'text-muted-foreground')}>{expiresText(t)}</td>
              <td className="px-4 py-3 text-right">
                {!t.revokedAt && confirm !== t.id && (
                  <Btn size="sm" variant="danger" onClick={() => setConfirm(t.id)}>
                    revogar
                  </Btn>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* celular: cartões */}
      <ul className="divide-y divide-border/60 md:hidden">
        {tokens.map((t) => (
          <li key={t.id} className={cx('px-4 py-3', t.revokedAt && 'opacity-55')}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{t.name}</div>
                <div className="font-mono text-[12px] text-muted-foreground">{t.prefix}…</div>
              </div>
              <RoleCell t={t} />
            </div>
            <div className="mt-1.5 text-[13px] text-muted-foreground">
              {t.lastFrom ? `${kindIcon[t.lastFrom.kind]} ${t.lastFrom.device} · ` : ''}
              {t.lastUsedAt ? `usado ${ago(t.lastUsedAt)}` : 'nunca usado'} · <span className={t.revokedAt || isExpired(t) ? 'text-bad' : t.expiresAt ? 'text-warn' : undefined}>{expiresText(t)}</span>
            </div>
            {!t.revokedAt && confirm !== t.id && (
              <Btn size="sm" variant="danger" className="mt-2" onClick={() => setConfirm(t.id)}>
                revogar
              </Btn>
            )}
            {confirm === t.id && confirmBox(t)}
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Criar

const EXPIRY: { value: number | null; label: string }[] = [
  { value: null, label: 'sem validade' },
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' },
]

function CreateDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role | null>('validador')
  const [caps, setCaps] = useState<Capability[]>(['ver'])
  const [expires, setExpires] = useState<number | null>(30)
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CreatedToken | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shown = role ? ROLE_CAPS[role] : caps

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      setCreated(await createToken({ name: name.trim(), role, caps: caps.filter((c) => !ADMIN_ONLY.includes(c)), expiresInDays: expires }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 md:items-center md:p-6" onClick={created ? undefined : onClose}>
      <div role="dialog" aria-label={created ? 'segredo do acesso' : 'novo acesso'} className="flex w-full flex-col overflow-y-auto border-border bg-card md:max-h-[90vh] md:max-w-2xl md:rounded-lg md:border" onClick={(e) => e.stopPropagation()}>
        {created ? (
          <SecretView created={created} onClose={onClose} />
        ) : (
          <>
            <header className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="font-display text-xl font-bold">Novo acesso</div>
              <button type="button" onClick={onClose} className="text-xl text-muted-foreground" aria-label="fechar">
                ×
              </button>
            </header>
            <div className="space-y-5 p-5">
              <Field label="nome (quem vai usar e em qual aparelho)">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Coach Ana · celular" className={inputCls} autoFocus />
              </Field>

              <div>
                <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">papel</div>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                  {[...ROLES, null].map((r) => (
                    <button
                      key={r ?? 'avulso'}
                      type="button"
                      onClick={() => setRole(r)}
                      className={cx('rounded-md border px-3 py-2 text-left', role === r ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/40')}
                    >
                      <div className={cx('text-[15px] font-semibold', role === r && 'text-primary')}>{r ? ROLE_META[r].label : 'Avulso'}</div>
                      <div className="text-[12px] leading-snug text-muted-foreground">{r ? ROLE_META[r].hint : 'escolher capacidades uma a uma'}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">{role ? `o que o papel ${ROLE_META[role].label} pode` : 'capacidades'}</div>
                <ul className="grid gap-1.5 md:grid-cols-2">
                  {CAPABILITIES.map((c) => {
                    const on = shown.includes(c)
                    const locked = !role && (c === 'ver' || ADMIN_ONLY.includes(c))
                    return (
                      <li key={c}>
                        <label className={cx('flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px]', on ? 'border-primary/40' : 'border-border', (role || locked) && 'cursor-default')}>
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={!!role || locked}
                            onChange={() => setCaps(on ? caps.filter((x) => x !== c) : [...caps, c])}
                            className="mt-0.5 accent-[var(--primary)]"
                          />
                          <span>
                            <span className={on ? 'text-foreground' : 'text-muted-foreground'}>{CAP_LABEL[c]}</span>
                            <span className="block font-mono text-[12px] text-muted-foreground">
                              {c}
                              {!role && ADMIN_ONLY.includes(c) && ' · só no papel admin'}
                            </span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </div>

              <div>
                <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">validade</div>
                <div className="flex flex-wrap gap-1.5">
                  {EXPIRY.map((e) => (
                    <button
                      key={e.label}
                      type="button"
                      onClick={() => setExpires(e.value)}
                      className={cx('rounded-md border px-3 py-1.5 text-[13px]', expires === e.value ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}
                    >
                      {e.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <footer className="mt-auto flex items-center justify-end gap-2 border-t border-border p-4">
              {error && <span className="mr-auto text-[13px] text-bad">✕ {error}</span>}
              <Btn onClick={onClose}>cancelar</Btn>
              <Btn variant="primary" disabled={!name.trim() || busy || (!role && caps.length < 2)} onClick={() => void submit()}>
                {busy ? 'criando…' : 'criar acesso'}
              </Btn>
            </footer>
          </>
        )}
      </div>
    </div>
  )
}

function SecretView({ created, onClose }: { created: CreatedToken; onClose: () => void }) {
  const [copied, setCopied] = useState<'token' | 'link' | null>(null)
  const copy = (what: 'token' | 'link', text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(what)
  }
  const t = created.token
  return (
    <>
      <header className="border-b border-border px-5 py-4">
        <div className="font-display text-xl font-bold">Acesso criado: {t.name}</div>
        <div className="mt-1 flex items-center gap-2 text-[13px] text-muted-foreground">
          <RoleCell t={t} /> {t.expiresAt ? `· ${expiresText(t)}` : '· sem validade'}
        </div>
      </header>
      <div className="space-y-4 p-5">
        <div role="alert" className="rounded-md border border-warn/50 bg-warn/10 px-3 py-2.5 text-[15px]">
          <b className="text-warn">⚠ Copie agora.</b> Este token aparece só esta vez — depois nem o admin consegue ver de novo. Perdeu? Revogue e crie outro.
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[auto_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-1.5">
            <Qr value={created.url} />
            <span className="max-w-[184px] text-center text-[12px] text-muted-foreground">
              uso único · vale até {new Date(created.qrExpiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (10 min)
            </span>
          </div>
          <div className="min-w-0 space-y-3">
            <div>
              <div className="mb-1 text-[13px] font-medium text-muted-foreground">token</div>
              <div className="break-all rounded-md border border-border bg-background px-3 py-2 font-mono text-[15px]" data-testid="secret">
                {created.secret}
              </div>
              <Btn size="sm" variant="primary" className="mt-2" onClick={() => copy('token', created.secret)}>
                {copied === 'token' ? '✓ copiado' : 'copiar token'}
              </Btn>
            </div>
            <div className="text-[13px] text-muted-foreground">
              <b className="text-foreground">No celular:</b> com o Tailscale ligado, aponte a câmera para o QR e toque no link. Abre já com este acesso, uma vez só, nos
              próximos 10 minutos. O token copiado continua valendo pela validade escolhida.
              <button type="button" onClick={() => copy('link', created.url)} className="mt-1 block text-primary hover:underline">
                {copied === 'link' ? '✓ link copiado' : 'ou copiar o link de entrada (uso único)'}
              </button>
            </div>
          </div>
        </div>
      </div>
      <footer className="mt-auto flex items-center justify-end gap-2 border-t border-border p-4">
        <Btn variant="primary" onClick={onClose}>
          já copiei, fechar
        </Btn>
      </footer>
    </>
  )
}

// ---------------------------------------------------------------------------
// Auditoria

const kindMeta: Record<AuditEntry['kind'], { label: string; tone: Tone }> = {
  entrar: { label: 'entrou', tone: 'muted' },
  gerar: { label: 'testar', tone: 'info' },
  trabalho: { label: 'trabalho', tone: 'info' },
  publicar: { label: 'publicou', tone: 'accent' },
  acessos: { label: 'acessos', tone: 'warn' },
  negado: { label: 'negado', tone: 'bad' },
  outro: { label: 'escrita', tone: 'muted' },
}

const matches = (e: AuditEntry, f: Filter) => f === 'todos' || e.kind === f || (f === 'publicar' && !!e.publish)

type Filter = 'todos' | 'negado' | 'publicar' | 'acessos'

function AuditList({ entries }: { entries: AuditEntry[] }) {
  const [filter, setFilter] = useState<Filter>('todos')
  const rows = entries.filter((e) => matches(e, filter))
  return (
    <Card
      pad={false}
      title="Quem fez o quê, quando e de onde"
      actions={
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          items={[
            { value: 'todos', label: 'tudo' },
            { value: 'negado', label: `negados (${entries.filter((e) => e.kind === 'negado').length})` },
            { value: 'publicar', label: 'publicações' },
            { value: 'acessos', label: 'acessos' },
          ]}
        />
      }
    >
      {!rows.length && (
        <div className="p-4">
          <Empty>Nada aqui.</Empty>
        </div>
      )}
      <ul className="divide-y divide-border/60">
        {rows.map((e) => (
          <li key={e.id} className="grid gap-x-4 gap-y-1 px-4 py-2.5 md:grid-cols-[110px_220px_minmax(0,1fr)_220px] md:items-center">
            <span className="text-[13px] text-muted-foreground" title={new Date(e.at).toLocaleString('pt-BR')}>
              {ago(e.at)}
            </span>
            <span className="flex items-center gap-1.5 text-[15px]">
              <span className="truncate font-medium">{e.who}</span>
              {e.role && <RoleBadge role={e.role} />}
            </span>
            <span className="flex items-start gap-2 text-[15px]">
              <Badge tone={kindMeta[e.kind].tone} className="mt-0.5">
                {kindMeta[e.kind].label}
              </Badge>
              <span className={e.kind === 'negado' ? 'text-bad' : undefined}>{e.what}</span>
            </span>
            <span className="text-[13px] text-muted-foreground md:text-right">
              {e.from.device} · <span className="font-mono">{e.from.ip}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
