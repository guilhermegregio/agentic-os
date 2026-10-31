// "Pedir ajuste": abre de qualquer tela com o contexto preenchido (produto, pergunta,
// gerador…). No real, `POST /api/works` com `{ product?, about?, text, workId?, attachments? }`:
// sem `workId` cria o trabalho e o texto vira a primeira mensagem do operador. Os anexos
// (`attachments`: ids do upload) exigem `anexos:enviar`; sem ela, o texto continua enviável.
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { post } from '~/lib/http'
import { PRODUCTS, type ProductId } from '~/lib/types'
import { DenyNote, GuardBtn, useCan } from './access'
import { AttachmentPicker, useAttachments } from './AssistantAttachments'
import { Btn } from './ui'

type AskContext = { product?: ProductId; about?: string; draft?: string; workId?: string }
const Ctx = createContext<(c: AskContext) => void>(() => {})

export const useAsk = () => useContext(Ctx)

/**
 * "Pedir ajuste" com trava: abrir trabalho exige `trabalhos:criar`; continuar um
 * trabalho (`workId`) exige `trabalhos:operar`. Sem a capacidade o botão **some**
 * (validador e leitura não veem "pedir ajuste"); `denied="disable"` mostra o motivo.
 */
export function AskBtn({ ctx, children, denied = 'hide', ...rest }: { ctx: AskContext } & Omit<ComponentProps<typeof GuardBtn>, 'cap'>) {
  const ask = useAsk()
  return (
    <GuardBtn cap={ctx.workId ? 'trabalhos:operar' : 'trabalhos:criar'} onClick={() => ask(ctx)} denied={denied} {...rest}>
      {children}
    </GuardBtn>
  )
}

const suggestions = [
  'Adicionar uma opção numa pergunta',
  'Remover uma pergunta da anamnese',
  'Trocar um exercício que não faz sentido',
  'O treino está longo demais para o tempo escolhido',
  'Gerar os cenários e me dizer se melhorou',
]

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [ctx, setCtx] = useState<AskContext | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const can = useCan()
  const files = useAttachments()
  const allowed = (c: AskContext | null) => can(c?.workId ? 'trabalhos:operar' : 'trabalhos:criar')

  const open = (c: AskContext) => {
    setCtx(c)
    setText(c.draft ?? '')
    setError(null)
    files.clear()
  }
  const send = async () => {
    setSending(true)
    setError(null)
    try {
      const body = { product: ctx?.product, about: ctx?.about, text: text.trim(), workId: ctx?.workId, ...(files.ids.length ? { attachments: files.ids } : {}) }
      const r = await post<{ id?: string; workId?: string }>('/api/works', body, () => ({ workId: ctx?.workId ?? 'w-017' }))
      setCtx(null)
      files.clear()
      navigate(`/works/${r.workId ?? r.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <Ctx.Provider value={open}>
      {children}
      {ctx && (
        <div className="app-shell fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setCtx(null)}>
          <aside className="flex h-full w-full flex-col border-l border-border bg-card md:w-[460px]" onClick={(e) => e.stopPropagation()}>
            <header className="border-b border-border px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="font-display text-xl font-bold">Pedir ajuste ao assistente</div>
                <button type="button" onClick={() => setCtx(null)} className="-mt-1 -mr-2 px-2 text-xl text-muted-foreground hover:text-foreground" aria-label="fechar">
                  ×
                </button>
              </div>
              <div className="mt-1 text-[13px] text-muted-foreground">
                Escreva como falaria com alguém do time. Ele prepara tudo numa cópia separada (worktree) — nada vai para o ar sem você validar.
              </div>
            </header>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="flex flex-wrap gap-1.5 text-[13px]">
                {ctx.product && <span className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-primary">{PRODUCTS[ctx.product].icon} {PRODUCTS[ctx.product].name}</span>}
                {ctx.about && <span className="rounded border border-border px-2 py-0.5 text-muted-foreground">sobre: {ctx.about}</span>}
                {ctx.workId && <span className="rounded border border-warn/40 px-2 py-0.5 text-warn">continua {ctx.workId}</span>}
              </div>
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={7}
                placeholder="Ex.: na musculação, quem marca dor no punho não deveria receber barra pronada…"
                className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-[15px] outline-none focus:border-ring"
              />
              <AttachmentPicker state={files} hint="Planilha, PDF ou foto do coach: o assistente lê, diz de qual anexo veio cada coisa e pergunta o que não entender." />
              <div>
                <div className="mb-1.5 text-[13px] text-muted-foreground">Ideias</div>
                <div className="flex flex-col gap-1.5">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => setText((t) => (t ? `${t}\n${s}` : s))} className="rounded-md border border-border px-3 py-1.5 text-left text-[13px] text-muted-foreground hover:border-primary/40 hover:text-foreground">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-md border border-border bg-background/50 p-3 text-[13px] text-muted-foreground">
                O assistente vai: <b className="text-foreground">1)</b> montar um plano e te mostrar · <b className="text-foreground">2)</b> alterar anamnese, preferências, Mastra, skills e scripts juntos ·{' '}
                <b className="text-foreground">3)</b> gerar os cenários e comparar com o que está no ar · <b className="text-foreground">4)</b> te chamar para validar.
              </div>
            </div>
            <footer className="flex items-center justify-end gap-2 border-t border-border p-4">
              {error && <span className="mr-auto text-[13px] text-bad">{error}</span>}
              {!allowed(ctx) && <DenyNote cap={ctx.workId ? 'trabalhos:operar' : 'trabalhos:criar'} className="mr-auto" />}
              <Btn onClick={() => setCtx(null)}>cancelar</Btn>
              <Btn variant="primary" disabled={!text.trim() || sending || files.uploading || !allowed(ctx)} onClick={() => void send()}>
                {ctx.workId ? 'enviar' : 'abrir trabalho'} →
              </Btn>
            </footer>
          </aside>
        </div>
      )}
    </Ctx.Provider>
  )
}
