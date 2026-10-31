// Detalhe do trabalho `regras`: o checklist de cópias (fonte única, skill, script, lesão,
// vídeo, validador, n8n) com o estado de cada uma no worktree, o rules-parity que segura o
// passo e a aba "Regras" com a diferença entre o no ar (main) e o trabalho.
import { useState } from 'react'
import { Link } from 'react-router'
import { Badge, Card, Empty, Loading, Mono, Tabs } from '~/components/ui'
import { cx } from '~/lib/format'
import { REPOS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getRulesDiff } from './api'
import type { RulesCopyState, WorkDetail } from './types'

const COPY_LABEL: Record<RulesCopyState['copy'], string> = {
  'fonte-unica': 'fonte única',
  skill: 'skill',
  script: 'script',
  lesao: 'lesão',
  video: 'vídeo',
  validador: 'validador',
  n8n: 'n8n',
}
const MODE: Record<NonNullable<WorkDetail['rules']>['mode'], string> = { mudar: 'mudar regras', consolidar: 'consolidar regras', alinhar: 'alinhar divergência' }

export function RulesWorkPanel({ w }: { w: WorkDetail }) {
  const [tab, setTab] = useState<'copias' | 'regras'>('copias')
  const r = w.rules!
  const done = r.checklist.filter((c) => c.state === 'done').length
  const inWorktree = r.checklist.filter((c) => c.state !== 'after-merge').length
  const green = r.parity.every((p) => p.ok)
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          Regras · {MODE[r.mode]} <Mono>{r.generator}</Mono>
        </span>
      }
      actions={<Badge tone={green ? 'ok' : 'bad'}>{green ? 'rules-parity verde' : 'rules-parity vermelho'}</Badge>}
    >
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'copias', label: `Cópias · ${done}/${inWorktree}` },
          { value: 'regras', label: 'Regras' },
        ]}
      />
      <div className="mt-3">{tab === 'copias' ? <Copies w={w} /> : <RulesDiffTab w={w} />}</div>
    </Card>
  )
}

function Copies({ w }: { w: WorkDetail }) {
  const r = w.rules!
  return (
    <div className="space-y-4">
      {r.mode === 'mudar' && r.changes.length > 0 && (
        <div className="text-[13px] text-muted-foreground">
          {r.changes.length} mudança(s) no pedido · {r.hasSource ? 'fonte única primeiro, depois as cópias' : 'sem fonte única: direto nas cópias (o script é a referência)'}
        </div>
      )}
      {r.mode === 'alinhar' && r.rule && (
        <div className="rounded-md border border-border p-3 text-[15px]">
          <div>
            <b>{r.rule.name}</b> <span className="text-muted-foreground">· {r.rule.section}</span>
          </div>
          <div className="text-[13px] text-muted-foreground">
            {r.hasSource ? 'fonte única' : 'script'}: <span className="text-foreground">{r.rule.value}</span>
          </div>
          <ul className="mt-1 list-inside list-disc text-[13px] text-bad">
            {r.rule.copies.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {r.mode === 'consolidar' && (
        <div className="rounded-md border border-warn/40 bg-warn/10 p-3 text-[13px]">
          <div className="font-semibold text-warn">Divergências para você decidir ({r.divergences?.length ?? 0}) — o assistente pergunta cada uma no chat</div>
          <ol className="mt-1 list-inside list-decimal space-y-0.5 text-foreground/90">
            {(r.divergences ?? []).map((d) => (
              <li key={d} className="break-words">
                {d}
              </li>
            ))}
          </ol>
        </div>
      )}

      {!r.parity.every((p) => p.ok) && (
        <div className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad">
          <b>Fica em “Alterando” até o rules-parity do worktree ficar verde:</b>
          <ul className="mt-1 list-inside list-disc">
            {r.parity.flatMap((p) => p.blockers).map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}

      <ul className="divide-y divide-border/60 rounded-md border border-border">
        {r.checklist.map((c) => (
          <li key={`${c.repo}:${c.path}#${c.symbol ?? ''}`} className="flex items-start gap-2 px-3 py-2">
            <span
              className={cx(
                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border text-xs',
                c.state === 'done' ? 'border-ok bg-ok/20 text-ok' : c.state === 'todo' ? 'border-warn' : 'border-border',
              )}
            >
              {c.state === 'done' ? '✓' : ''}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
                <Badge tone="info">{COPY_LABEL[c.copy]}</Badge>
                <Badge tone={c.repo === 'vault-nxt' ? 'muted' : 'info'}>{c.repo === 'vault-nxt' ? 'vault-nxt' : REPOS[c.repo].label}</Badge>
                {c.state === 'after-merge' && <Badge tone="warn">atualizar no vault depois do merge</Badge>}
                <span className="text-muted-foreground">{c.what}</span>
              </span>
              <Mono className="mt-1 block break-all bg-transparent px-0 text-xs text-foreground/80">
                {c.path}
                {c.symbol ? `#${c.symbol}` : ''}
              </Mono>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-muted-foreground">
        O validador mora no vault-nxt, fora dos worktrees: o assistente não escreve lá. Ele entra aqui como lembrete e não segura o rules-parity.
      </p>
    </div>
  )
}

function RulesDiffTab({ w }: { w: WorkDetail }) {
  const { data, error } = useApi(() => getRulesDiff(w.id), [w.id, w.updatedAt])
  if (error) return <div className="text-[15px] text-bad">{error}</div>
  if (!data) return <Loading />
  if (!data.generators.length) return <Empty>Nada para comparar ainda.</Empty>
  return (
    <div className="space-y-4">
      {data.generators.map((g) => (
        <div key={g.generator}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span>
              <b>{g.label}</b> <span className="text-muted-foreground">· no ar: {g.origin.main === 'fonte-unica' ? 'fonte única' : 'script'} · trabalho: {g.origin.work === 'fonte-unica' ? 'fonte única' : 'script'}</span>
            </span>
            <Link to={`/products/${w.product}?tab=regras&gen=${g.generator}&root=${w.id}`} className="text-primary hover:underline">
              ver as regras do trabalho →
            </Link>
          </div>
          {g.error ? (
            <div className="text-[13px] text-bad">✕ {g.error}</div>
          ) : !g.rows.length ? (
            <Empty>Nenhuma regra diferente do que está no ar.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="border-b border-border text-left uppercase tracking-wider text-muted-foreground">
                    <th className="px-2 py-1.5 font-medium">seção</th>
                    <th className="px-2 py-1.5 font-medium">regra</th>
                    <th className="px-2 py-1.5 font-medium">no ar</th>
                    <th className="px-2 py-1.5 font-medium">trabalho</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((x) => (
                    <tr key={`${x.section}|${x.rule}`} className="border-b border-border/50 last:border-0">
                      <td className="px-2 py-1.5 text-muted-foreground">{x.section}</td>
                      <td className="px-2 py-1.5 font-medium">{x.rule}</td>
                      <td className="px-2 py-1.5 text-bad">{x.main}</td>
                      <td className="px-2 py-1.5 text-ok">{x.work}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
      <p className="text-[13px] text-muted-foreground">Regra nova só vale quando sobe: até o trabalho ir ao ar, as regras e a geração no ar continuam as antigas.</p>
    </div>
  )
}
