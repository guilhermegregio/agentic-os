// Detalhe do trabalho: os anexos (nome, tamanho, tipo), a origem de cada item da proposta
// de regras (o cartão da proposta é o do plano, no topo: `FlowTop`) e as regras aceitas
// de um `novo-produto`.
import { KIND_ICON, KIND_LABEL, fmtSize } from '~/components/AssistantAttachments'
import { Badge, Card, Mono } from '~/components/ui'
import { RulesReview } from '../rules/NewProductPage'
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
