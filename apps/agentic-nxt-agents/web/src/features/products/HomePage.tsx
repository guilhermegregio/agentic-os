import { Link, useNavigate } from 'react-router'
import { GuardBtn } from '~/components/access'
import { AskBtn } from '~/components/Assistant'
import { Badge, Card, Dot, PageHeader } from '~/components/ui'
import { listShipQueue, listWorks } from '~/features/works/api'
import { statusMeta } from '~/features/works/meta'
import { ShipQueue } from '~/features/works/ShipQueue'
import { WorkStepChip } from '~/features/works/WorkStepChip'
import type { Work } from '~/features/works/types'
import { ago, pct } from '~/lib/format'
import { PRODUCTS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { listProducts } from './api'
import { isInProgress, type InProgressProduct } from './types'

/** `need`: o que falta do seu lado, derivado pelo server do passo e do checklist (`GET /api/works`). */
type NeedWork = Work & { need?: string }

const needText = (w: NeedWork) => w.need ?? (w.status === 'waiting-human' ? 'O assistente está esperando sua resposta.' : 'Pronto para você validar.')

export function HomePage() {
  const { data: products } = useApi(listProducts)
  const { data: works } = useApi(listWorks)
  const { data: ship } = useApi(listShipQueue)
  const needYou = ((works ?? []) as NeedWork[]).filter((w) => w.status === 'waiting-human' || w.status === 'ready-to-validate')
  const navigate = useNavigate()
  const live = (products ?? []).filter((p) => !isInProgress(p))
  const born = (products ?? []).filter(isInProgress)

  return (
    <>
      <PageHeader
        title="Início"
        subtitle="O que está no ar (main), o que está sendo mexido (worktrees) e o que precisa de você."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <GuardBtn cap="produtos:criar" onClick={() => navigate('/products/new')}>
              🆕 novo produto
            </GuardBtn>
            <AskBtn variant="primary" ctx={{}}>
              💬 pedir ajuste
            </AskBtn>
          </div>
        }
      />
      <div className="space-y-5">
        <ShipQueue works={ship ?? []} />

        {needYou.length > 0 && (
          <Card title={`Precisa de você · ${needYou.length}`} pad={false}>
            {needYou.map((w) => (
              <Link key={w.id} to={`/works/${w.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/60 px-4 py-3 last:border-0 hover:bg-muted/30">
                <Dot tone={statusMeta[w.status].tone} pulse />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-medium">
                    <span className="mr-2 font-mono text-[13px] text-muted-foreground">{w.id}</span>
                    {w.title}
                  </div>
                  <div className="truncate text-[13px] text-warn">{needText(w)}</div>
                </div>
                <Badge className="max-md:hidden">
                  {PRODUCTS[w.product].icon} {PRODUCTS[w.product].short}
                </Badge>
                <WorkStepChip step={w.step} className="max-md:ml-6 max-md:w-full" />
              </Link>
            ))}
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {live.map((p) => {
            if (isInProgress(p)) return null
            const active = p.works.filter((w) => w.step < 7)
            return (
              <Link key={p.id} to={`/products/${p.id}`} className="group flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 hover:border-primary/50">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-2xl">{p.icon}</span>
                  <div>
                    <div className="font-display text-xl font-bold group-hover:text-primary">{p.name}</div>
                    <div className="text-[13px] text-muted-foreground">{p.generatorSummary}</div>
                  </div>
                </div>
                <dl className="mt-4 space-y-2 text-[13px]">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">No ar (main)</dt>
                    <dd>{p.publishedAt ? `atualizado ${ago(p.publishedAt)}` : '—'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Perguntas da anamnese</dt>
                    <dd>
                      {p.health.broken ? <span className="text-bad">✕ {p.health.broken} de {p.health.questions} desencontradas</span> : <span className="text-ok">✓ {p.health.questions} pareadas</span>}
                    </dd>
                  </div>
                  {p.health.notEditable > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Não editáveis nas preferências</dt>
                      <dd className="text-warn">{p.health.notEditable}</dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Qualidade dos testes</dt>
                    <dd className={p.qualityPassRate == null ? 'text-muted-foreground' : p.qualityPassRate < 0.9 ? 'text-warn' : 'text-ok'}>{p.qualityPassRate == null ? 'sem avaliação' : pct(p.qualityPassRate)}</dd>
                  </div>
                </dl>
                <div className="mt-4 border-t border-border pt-3">
                  <div className="mb-2 text-[13px] uppercase tracking-wider text-muted-foreground">Em andamento</div>
                  {active.length ? (
                    <ul className="space-y-2.5">
                      {active.map((w) => (
                        <li key={w.id} className="flex items-center justify-between gap-3 text-[13px]">
                          <span className="min-w-0 truncate">
                            <span className="mr-1 font-mono text-muted-foreground">{w.id}</span>
                            {w.title}
                          </span>
                          <WorkStepChip step={w.step} className="w-32 shrink-0" />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-[13px] text-muted-foreground">nada sendo mexido</div>
                  )}
                </div>
              </Link>
            )
          })}
          {born.map((p) => (
            <BornCard key={p.id} p={p} />
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border px-4 py-3 text-[13px] text-muted-foreground">
          <span>HYROX não aparece aqui: não tem gerador (a skill só formata treino do coach).</span>
          <Link to="/sync" className="text-primary hover:underline">
            checagens técnicas entre os repos →
          </Link>
        </div>
      </div>
    </>
  )
}

/** Produto que só existe num trabalho `novo-produto`: em andamento, nunca "no ar". */
function BornCard({ p }: { p: InProgressProduct }) {
  return (
    <Link to={`/works/${p.workId}`} className="group flex min-w-0 flex-col rounded-lg border border-dashed border-warn/50 bg-card p-4 hover:border-primary/50">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-2xl">{p.icon}</span>
        <div className="min-w-0">
          <div className="font-display text-xl font-bold group-hover:text-primary">{p.name}</div>
          <div className="text-[13px] text-muted-foreground">
            <span className="font-mono">{p.id}</span> · {p.generatorSummary}
          </div>
        </div>
        <Badge tone="warn" className="ml-auto shrink-0">
          em andamento
        </Badge>
      </div>
      <p className="mt-3 text-[13px] text-muted-foreground">{p.description} Ainda não está no ar: só existe no trabalho, até você validar e publicar.</p>
      <div className="mt-4 border-t border-border pt-3">
        <div className="mb-2 text-[13px] uppercase tracking-wider text-muted-foreground">Em andamento</div>
        <ul className="space-y-2.5">
          {p.works.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">
                <span className="mr-1 font-mono text-muted-foreground">{w.id}</span>
                {w.title}
              </span>
              <WorkStepChip step={w.step} className="w-32 shrink-0" />
            </li>
          ))}
        </ul>
      </div>
    </Link>
  )
}
