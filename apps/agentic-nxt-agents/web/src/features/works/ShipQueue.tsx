import { useState } from 'react'
import { Link } from 'react-router'
import { GuardLink } from '~/components/access'
import { Badge, Btn } from '~/components/ui'
import { ago } from '~/lib/format'
import { isMock } from '~/lib/http'
import { PRODUCTS, REPOS } from '~/lib/types'
import { publishWork } from './api'
import type { WorkDetail } from './types'

/** Faixa "Pronto para produção": tudo validado, só falta você mergear e publicar. */
export function ShipQueue({ works: all, onChange }: { works: WorkDetail[]; onChange?: () => void }) {
  const [live, setLive] = useState<string[]>([])
  const [msg, setMsg] = useState<Record<string, string>>({})
  const works = all.filter((w) => !live.includes(w.id))
  // "marcar como no ar": o server recusa dizendo qual repo falta mergear.
  const publish = async (id: string) => {
    try {
      await publishWork(id)
      setLive((l) => [...l, id])
      onChange?.()
    } catch (e) {
      setMsg((m) => ({ ...m, [id]: e instanceof Error ? e.message : String(e) }))
    }
  }
  if (!works.length) return null
  return (
    <section className="rounded-lg border border-accent/40 bg-accent/5">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-accent/20 px-4 py-2.5">
        <h2 className="text-[15px] font-semibold text-accent">🚀 Pronto para produção · {works.length}</h2>
        <span className="text-[13px] text-muted-foreground">validados por você — esperando merge e deploy (o assistente não faz deploy)</span>
      </header>
      <div className="divide-y divide-accent/10">
        {works.map((w) => (
          <div key={w.id} className="grid items-start gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:gap-4">
            <div className="min-w-0">
              <Link to={`/works/${w.id}`} className="font-medium hover:text-primary">
                <span className="mr-2 font-mono text-[13px] text-muted-foreground">{w.id}</span>
                {w.title}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                <Badge>
                  {PRODUCTS[w.product].icon} {PRODUCTS[w.product].short}
                </Badge>
                {w.ship && <span>validado por {w.ship.approvedBy} · {ago(w.ship.approvedAt)}</span>}
                {w.tests && <span>· testes: {w.tests.better} melhor, {w.tests.worse} pior</span>}
              </div>
            </div>
            <div className="space-y-1 text-[13px]">
              {w.ship?.merges.map((m) => (
                <div key={m.repo} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Badge tone="info">{m.repo}</Badge>
                  <span className="text-muted-foreground">{REPOS[m.repo].label}</span>
                  <span className="font-mono">{m.branch}</span>
                  <span className="text-muted-foreground">→ main · {m.commits} commit(s)</span>
                </div>
              ))}
              {w.ship?.deploySteps[0] && <div className="text-muted-foreground">1º {w.ship.deploySteps[0]}</div>}
              {msg[w.id] && <div className="text-bad">{msg[w.id]}</div>}
            </div>
            <div className="flex flex-col gap-1.5 md:w-56">
              {isMock() ? (
                <>
                  <GuardLink cap="deploy" size="sm" to={`/works/${w.id}/publicar`}>
                    🚀 publicar…
                  </GuardLink>
                  <Link to={`/works/${w.id}`}>
                    <Btn size="sm" variant="ghost" className="w-full">
                      ver trabalho
                    </Btn>
                  </Link>
                </>
              ) : (
                <>
                  <Link to={`/works/${w.id}`}>
                    <Btn size="sm" variant="primary" className="w-full">
                      ver roteiro de merge
                    </Btn>
                  </Link>
                  <Btn size="sm" variant="ghost" onClick={() => void publish(w.id)}>
                    marcar como no ar
                  </Btn>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
