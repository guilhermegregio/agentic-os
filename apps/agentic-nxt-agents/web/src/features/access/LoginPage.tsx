import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { RoleBadge, useAccess } from '~/components/access'
import { Badge, Btn } from '~/components/ui'
import { CAP_LABEL, isCapability, isRole, ROLE_META } from '~/lib/access'
import { cx } from '~/lib/format'
import { login, redeemQr } from './api'
import { SAMPLE_TOKENS, TAILNET_URL } from './mock'
import type { LoginFail, LoginResult } from './types'

const errorTitle: Record<LoginFail, string> = {
  invalido: 'Token inválido',
  revogado: 'Acesso revogado',
  expirado: 'Acesso vencido',
  qr: 'Este QR não vale mais',
}

/** Motivo de ter caído aqui (401 no meio do uso) → o mesmo aviso de quem tenta entrar. */
const kickedFail: Record<string, LoginFail> = { revoked: 'revogado', expired: 'expirado', invalid_token: 'invalido' }

/** O que o acesso pode, para o "Bem-vindo": o resumo do papel, ou as capacidades do avulso. */
function canText(r: Extract<LoginResult, { ok: true }>) {
  const role = r.principal.role
  if (isRole(role)) return ROLE_META[role].hint
  return r.principal.caps.filter(isCapability).map((c) => CAP_LABEL[c]).join(', ')
}

/** Entrar: colar o token ou abrir pelo QR (celular na tailnet). Fora do Shell. */
export function LoginPage() {
  const navigate = useNavigate()
  const { signIn, mock, kicked } = useAccess()
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<LoginResult | null>(() =>
    kicked && kickedFail[kicked.code] ? { ok: false, reason: kickedFail[kicked.code], detail: kicked.error } : null,
  )
  const [fromQr, setFromQr] = useState(false)

  const finish = (r: LoginResult) => {
    setResult(r)
    if (r.ok) {
      signIn(r.token, r.principal)
      setTimeout(() => navigate('/', { replace: true }), 900)
    }
  }

  const run = async (fn: () => Promise<LoginResult>) => {
    setBusy(true)
    setResult(null)
    try {
      finish(await fn())
    } catch (e) {
      setResult({ ok: false, reason: 'invalido', detail: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  const enter = (s: string) => run(() => login(s))

  // QR: o link traz no fragmento (`#qr=…`, que não vai ao servidor como URL) um código de
  // uso único — nunca o token. Limpa a barra antes de trocar o código pelo token.
  const once = useRef(false)
  useEffect(() => {
    if (once.current) return
    once.current = true
    const code = new URLSearchParams(window.location.hash.slice(1)).get('qr')
    if (!code) return
    window.history.replaceState(null, '', window.location.pathname)
    setFromQr(true)
    void run(() => redeemQr(code))
  }, [])

  return (
    <div className="app-shell flex min-h-screen items-start justify-center px-4 py-8 md:items-center md:py-12">
      <div className="w-full max-w-4xl">
        <div className="mb-6 text-center md:text-left">
          <div className="font-display text-[28px] font-bold leading-none">
            agentic<span className="text-primary">·</span>nxt
          </div>
          <div className="mt-1 text-[15px] text-muted-foreground">agents de geração de treino · acesso pela tailnet</div>
        </div>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="rounded-lg border border-border bg-card p-5">
            <h1 className="font-display text-xl font-bold">Entrar com seu token</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">Cole o token que o admin te passou. Ele fica salvo neste aparelho até você sair.</p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                void enter(secret)
              }}
            >
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-muted-foreground">token</span>
                <input
                  value={secret}
                  onChange={(e) => {
                    setSecret(e.target.value)
                    setResult(null)
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="nxtag_…"
                  className={cx(
                    'h-11 w-full rounded-md border bg-background px-3 font-mono text-[15px] outline-none focus:border-ring',
                    result && !result.ok ? 'border-bad' : 'border-input',
                  )}
                />
              </label>
              <Btn type="submit" variant="primary" className="h-11 w-full" disabled={!secret.trim() || busy}>
                {busy ? 'conferindo…' : 'entrar'}
              </Btn>
            </form>

            {fromQr && busy && <p className="mt-3 text-[15px] text-muted-foreground">Entrando pelo QR…</p>}
            {result && !result.ok && (
              <div role="alert" className="mt-4 rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5">
                <div className="text-[15px] font-semibold text-bad">✕ {errorTitle[result.reason]}</div>
                <div className="mt-0.5 text-[15px] text-foreground/90">{result.detail}</div>
              </div>
            )}
            {result?.ok && (
              <div role="status" className="mt-4 rounded-md border border-ok/40 bg-ok/10 px-3 py-2.5 text-[15px]">
                <span className="font-semibold text-ok">✓ Bem-vindo, {result.principal.name}.</span> Seu acesso:{' '}
                <RoleBadge role={isRole(result.principal.role) ? result.principal.role : null} caps={result.principal.caps.length} />{' '}
                <span className="text-muted-foreground">— {canText(result)}.</span>
              </div>
            )}

            {mock && (
              <div className="mt-5 rounded-md border border-dashed border-warn/50 p-3">
                <div className="mb-2 text-[12px] font-medium uppercase tracking-wider text-warn">mock · tokens de exemplo</div>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_TOKENS.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => {
                        setSecret(t.value)
                        void enter(t.value)
                      }}
                      className="rounded-md border border-border px-2 py-1 text-[13px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold">Abrir pelo QR</h2>
              <Badge tone="info">celular</Badge>
            </div>
            <p className="mt-1 text-[15px] text-muted-foreground">O jeito mais fácil no celular: nada de copiar token comprido.</p>
            <ol className="mt-4 space-y-3 text-[15px]">
              {[
                ['Tailscale no celular', 'Instale o app Tailscale e entre com a conta que o admin liberou. Sem isso o endereço não abre (ele não está na internet aberta).'],
                ['Peça o QR ao admin', 'Em Acessos → novo acesso, o admin cria o seu e mostra o QR na tela dele (aparece uma vez só).'],
                ['Aponte a câmera', 'A câmera do celular reconhece o QR e oferece abrir o link. Toque nele.'],
                ['Pronto', 'O agentic·nxt abre já com o seu acesso. Para entrar de novo, use o atalho na tela inicial.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-primary text-[13px] font-bold text-primary">{i + 1}</span>
                  <span>
                    <b>{t}.</b> <span className="text-muted-foreground">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-4 rounded-md border border-border bg-background/50 p-3 text-[13px] text-muted-foreground">
              O QR abre <span className="break-all font-mono text-foreground">{mock ? TAILNET_URL : window.location.origin}/entrar#qr=…</span>. Depois do <span className="font-mono">#</span> vai um código de uso único, nunca o token: ele não vai ao
              servidor como URL, vale uma vez só e vence 10 minutos depois de criado. Não mande a foto do QR por WhatsApp.
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
