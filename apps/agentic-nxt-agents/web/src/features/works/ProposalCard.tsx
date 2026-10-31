// Detalhe do trabalho: os anexos (nome, tamanho, tipo), o cartão Proposta (trabalho
// `regras` aberto com anexos: itens antes → depois com a origem, perguntas do operador,
// "aceitar" e "pedir correções") e as regras aceitas de um `novo-produto`.
import { useState } from 'react'
import { GuardBtn } from '~/components/access'
import { KIND_ICON, KIND_LABEL, fmtSize } from '~/components/AssistantAttachments'
import { Badge, Card, Empty, inputCls, Mono } from '~/components/ui'
import { cx } from '~/lib/format'
import { RulesReview } from '../rules/NewProductPage'
import { acceptProposal, reviseProposal } from './api'
import type { WorkDetail } from './types'

export function AttachmentsCard({ w }: { w: WorkDetail }) {
  const list = w.attachments ?? []
  if (!list.length) return null
  return (
    <Card pad={false} title={`Anexos · ${list.length}`} actions={<span className="text-[13px] text-muted-foreground">guardados com o trabalho, fora dos repos</span>}>
      <ul className="divide-y divide-border/60">
        {list.map((a) => (
          <li key={a.n} className="flex items-start gap-2.5 px-4 py-2.5 text-[15px]">
            <span>{KIND_ICON[a.kind]}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{a.name}</span>
              <span className="text-[13px] text-muted-foreground">
                {KIND_LABEL[a.kind]} · {fmtSize(a.size)}
              </span>
              {a.warnings.map((x) => (
                <span key={x} className="block text-[13px] text-warn">
                  ⚠ {x}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** "da planilha X", "da foto Y", "do pedido", "das regras atuais". */
export function originLabel(w: WorkDetail, from: string): string {
  if (from === 'pedido') return 'do pedido'
  if (from === 'regras atuais') return 'das regras atuais'
  const a = w.attachments?.find((x) => x.name === from)
  const kind = !a ? 'anexo' : a.kind === 'xlsx' || a.kind === 'csv' ? 'planilha' : a.kind === 'image' ? 'foto' : a.kind === 'pdf' ? 'PDF' : 'texto'
  return `${kind === 'foto' || kind === 'planilha' ? 'da' : 'do'} ${kind} ${from}`
}

const STATUS: Record<NonNullable<WorkDetail['proposal']>['status'], { label: string; tone: 'muted' | 'warn' | 'info' | 'ok' }> = {
  waiting: { label: 'o assistente está lendo os anexos', tone: 'muted' },
  proposed: { label: 'esperando você revisar', tone: 'warn' },
  revising: { label: 'o assistente está corrigindo', tone: 'info' },
  accepted: { label: 'aceita: virou a mudança do trabalho', tone: 'ok' },
}

export function ProposalCard({ w, onChange }: { w: WorkDetail; onChange: (next?: WorkDetail) => void }) {
  const p = w.proposal
  const [fix, setFix] = useState('')
  const [busy, setBusy] = useState<'accept' | 'fix' | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!p) return null
  const open = p.status === 'proposed'
  const run = async (kind: 'accept' | 'fix') => {
    setBusy(kind)
    setError(null)
    try {
      onChange(kind === 'accept' ? await acceptProposal(w.id) : await reviseProposal(w.id, fix))
      if (kind === 'fix') setFix('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Card title={`Proposta · ${p.items.length} ${p.items.length === 1 ? 'item' : 'itens'}`} actions={<Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>}>
      {p.items.length === 0 ? (
        <Empty>O assistente ainda não mandou a proposta. Nada é aplicado antes de você revisar e aceitar.</Empty>
      ) : (
        <ol className="space-y-2">
          {p.items.map((it, i) => (
            <li key={i} className="flex gap-2 text-[15px]">
              <span className="mt-0.5 font-mono text-[13px] text-muted-foreground">{i + 1}.</span>
              <span className="min-w-0 flex-1">
                <span className="block">{it.summary}</span>
                <span className="text-[13px] text-info">↳ {originLabel(w, it.from)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {p.questions.length > 0 && (
        <div className="mt-3 rounded-md border border-warn/40 bg-warn/10 p-3">
          <div className="mb-1 text-[13px] font-semibold text-warn">O assistente pergunta (não inventou esses valores):</div>
          <ul className="list-inside list-disc space-y-1 text-[15px]">
            {p.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
      {p.status !== 'accepted' && (
        <div className="mt-4 space-y-2">
          <textarea value={fix} onChange={(e) => setFix(e.target.value)} rows={2} placeholder="pedir correções: ex.: o leg press fica em A; a semana 2 é RIR 3…" className={cx(inputCls, 'h-auto py-2')} />
          <div className="flex flex-wrap items-start justify-end gap-2">
            {error && <span className="mr-auto text-[13px] text-bad">✕ {error}</span>}
            <GuardBtn cap="trabalhos:operar" disabled={!fix.trim() || busy !== null || p.status === 'revising'} onClick={() => void run('fix')}>
              {busy === 'fix' ? 'mandando…' : 'pedir correções'}
            </GuardBtn>
            <GuardBtn cap="regras:editar" variant="primary" disabled={!open || !p.items.length || busy !== null} onClick={() => void run('accept')}>
              {busy === 'accept' ? 'aceitando…' : 'aceitar'}
            </GuardBtn>
          </div>
          <p className="text-[13px] text-muted-foreground">Nada vai para o worktree antes do aceite. Aceitar transforma a proposta na mudança do trabalho; o assistente então altera as cópias e testa.</p>
        </div>
      )}
    </Card>
  )
}

export function NewProductCard({ w }: { w: WorkDetail }) {
  if (w.kind !== 'novo-produto' || !w.newProduct) return null
  const np = w.newProduct
  return (
    <Card title="Produto novo" actions={<Badge tone="warn">em andamento · não está no ar</Badge>}>
      <div className="flex flex-wrap items-center gap-2 text-[15px]">
        <b>{np.name}</b>
        <Mono>{np.slug}</Mono>
        {np.modality && <Badge tone="info">{np.modality}</Badge>}
        {np.baseFamily && <Badge>família {np.baseFamily}</Badge>}
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">
        Fonte única em <Mono>skills/{np.slug}/rules.json</Mono> (worktree do nxt-training-agents). O assistente segue o playbook: spec e protótipo primeiro, cada um parando para a sua validação.
      </p>
      {w.newProductRules && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[15px] text-primary">regras aceitas{w.newProductRules.gaps.length ? ` · ${w.newProductRules.gaps.length} lacuna(s)` : ''}</summary>
          <div className="mt-3">
            <RulesReview rules={w.newProductRules.rules} gaps={w.newProductRules.gaps} />
          </div>
        </details>
      )}
    </Card>
  )
}
