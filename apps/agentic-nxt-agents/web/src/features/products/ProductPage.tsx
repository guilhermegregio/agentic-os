import { Link, useParams, useSearchParams } from 'react-router'
import { AskBtn } from '~/components/Assistant'
import { Badge, Card, Loading, Tabs } from '~/components/ui'
import { RulesView } from '~/features/rules/RulesView'
import { SheetsView } from '~/features/rules/SheetsView'
import { QuestionsView } from '~/features/sync/QuestionsView'
import { WorkStepChip } from '~/features/works/WorkStepChip'
import { ago, cx, pct } from '~/lib/format'
import type { ProductId } from '~/lib/types'
import { REPOS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getProduct } from './api'
import { FlowView } from './FlowView'
import { TestsView } from './TestsView'
import type { Product } from './types'

type Tab = 'perguntas' | 'fluxo' | 'regras' | 'planilhas' | 'testar' | 'geradores' | 'trabalhos'

export function ProductPage() {
  const { id = 'weight-training' } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) ?? 'perguntas'
  const { data: p } = useApi(() => getProduct(id as ProductId), [id])
  if (!p) return <Loading />
  const active = p.works.filter((w) => w.step < 7)

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-[28px]">{p.icon}</span>
          <div>
            <h1 className="font-display text-[24px] font-bold md:text-[28px]">{p.name}</h1>
            <p className="text-[15px] text-muted-foreground">{p.description}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
              <Badge tone="ok">● no ar (main){p.publishedAt && ` · atualizado ${ago(p.publishedAt)}`}</Badge>
              {active.length > 0 && <Badge tone="warn">{active.length} trabalho(s) em andamento</Badge>}
              {p.appPaths.map((a) => (
                <span key={a} className="break-all font-mono text-muted-foreground">
                  {a}
                </span>
              ))}
            </div>
          </div>
        </div>
        <AskBtn variant="primary" ctx={{ product: p.id }}>
          💬 pedir ajuste
        </AskBtn>
      </div>

      <Tabs<Tab>
        className="mb-4"
        value={tab}
        onChange={(t) => setParams({ tab: t })}
        items={[
          { value: 'perguntas', label: `1 · Perguntas da anamnese${p.health.broken ? ` (${p.health.broken} ✕)` : ''}` },
          { value: 'fluxo', label: '2 · Como o treino é gerado' },
          { value: 'regras', label: '3 · Regras' },
          { value: 'testar', label: '4 · Testar e comparar' },
          { value: 'planilhas', label: 'Planilhas' },
          { value: 'geradores', label: 'Geradores' },
          { value: 'trabalhos', label: `Trabalhos (${active.length})` },
        ]}
      />

      {tab === 'perguntas' && <QuestionsView product={p.id} />}
      {tab === 'fluxo' && <FlowView flow={p.flow} scenarios={p.scenarios} />}
      {tab === 'regras' && <RulesView product={p.id} />}
      {tab === 'planilhas' && <SheetsView product={p.id} />}
      {tab === 'testar' && <TestsView product={p} />}
      {tab === 'geradores' && <Generators p={p} />}
      {tab === 'trabalhos' && <ProductWorks p={p} />}
    </>
  )
}

function Generators({ p }: { p: Product }) {
  return (
    <Card pad={false} title="Skills, scripts e workflow deste produto" className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[15px]">
        <thead className="text-left text-[13px] uppercase tracking-wider text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-4 py-2 font-medium">o quê</th>
            <th className="px-2 py-2 font-medium">tipo</th>
            <th className="px-2 py-2 font-medium">no ar (main)</th>
            <th className="px-2 py-2 font-medium">em andamento</th>
            <th className="px-4 py-2 text-right font-medium">qualidade</th>
          </tr>
        </thead>
        <tbody>
          {p.generators.map((g) => (
            <tr key={g.id} className="border-b border-border/60 last:border-0">
              <td className="px-4 py-2.5">
                <div>{g.label}</div>
                <div className="font-mono text-xs text-muted-foreground">
                  {REPOS[g.repo].label} · {g.id}
                </div>
              </td>
              <td className="px-2 py-2.5">
                <Badge tone={g.kind === 'skill' ? 'accent' : g.kind === 'workflow' ? 'muted' : 'info'}>{g.kind}</Badge>
              </td>
              <td className="px-2 py-2.5 text-[13px] text-muted-foreground">
                <span className="font-mono">@{g.publishedSha}</span>
                {g.publishedAt && ` · ${ago(g.publishedAt)}`}
              </td>
              <td className="px-2 py-2.5">
                {g.workId ? (
                  <Link to={`/works/${g.workId}`}>
                    <Badge tone="warn">🔧 {g.workId}</Badge>
                  </Link>
                ) : (
                  <span className="text-[13px] text-muted-foreground">—</span>
                )}
              </td>
              <td className={cx('px-4 py-2.5 text-right font-mono text-[13px]', (g.passRate ?? 1) < 0.9 ? 'text-warn' : 'text-ok')}>{g.passRate != null ? pct(g.passRate) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function ProductWorks({ p }: { p: Product }) {
  return (
    <Card pad={false} title="Trabalhos deste produto">
      {p.works.length === 0 && <div className="px-4 py-3 text-[13px] text-muted-foreground">nada sendo mexido neste produto</div>}
      {p.works.map((w) => (
        <Link key={w.id} to={`/works/${w.id}`} className="flex items-center gap-4 border-b border-border/60 px-4 py-3 last:border-0 hover:bg-muted/30">
          <span className="font-mono text-[13px] text-muted-foreground">{w.id}</span>
          <span className="flex-1 text-[15px]">{w.title}</span>
          <WorkStepChip step={w.step} />
        </Link>
      ))}
    </Card>
  )
}
