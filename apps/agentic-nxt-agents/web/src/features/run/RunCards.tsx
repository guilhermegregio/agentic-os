// Cards de um run na raiz certa: run "no ar" → os componentes da main, renderizados aqui;
// run de trabalho com worktree do app → iframe do Vite de preview daquela raiz (proc da
// API, `server/preview`), que renderiza `CardsPreview` com os componentes do worktree.
// O preview vem pela mesma origem (`/preview/<id>/`, proxy da API): nada de 127.0.0.1
// no navegador, e o acesso do iframe é o cookie que o `GET /api/preview/cards` devolve.
import { useEffect, useRef, useState } from 'react'
import type { Run } from '~/lib/types'
import { FormatError, PhoneFrame, WorkoutCards } from './AppCards'
import { getCardsRoot } from './api'
import { type CheckedPlan, type Section, workoutOf } from './parsed'
import type { CardsMessage, CardsRoot } from './types'

const sectionLabel: Record<Section, string> = { warmup: 'Warmup', workouts: 'Exercícios', mobility: 'Mobility' }

/** O conteúdo do celular: erro legível se o formato não bate, senão o card do app. */
export function CardsBody({ run, plan, section, day }: { run: Run; plan: CheckedPlan; section: Section; day: number }) {
  if (!plan.days.length) return <FormatError title="O app não entende este treino" problems={plan.problems} />
  const dayProblems = section === 'workouts' ? plan.byDay.get(day) : undefined
  if (dayProblems?.length) return <FormatError title="Este dia não segue o formato dos cards" problems={dayProblems} />
  const w = workoutOf(run, section, day)
  if (!w) return <div className="p-6 text-[15px] text-muted-foreground">Sem {sectionLabel[section]} neste dia.</div>
  return <WorkoutCards workout={w} runId={run.id} />
}

function useCardsRoot(runId: string) {
  const [root, setRoot] = useState<CardsRoot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let tries = 0
    setRoot(null)
    setError(null)
    const load = () =>
      getCardsRoot(runId).then(
        (r) => {
          if (!alive) return
          setRoot(r)
          // o Vite do worktree ainda subindo: pergunta de novo
          if (!r.ready && ++tries < 40) setTimeout(load, 1500)
        },
        (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
      )
    void load()
    return () => {
      alive = false
    }
  }, [runId])
  return { root, error }
}

function PreviewFrame({ root, run, section, day }: { root: CardsRoot & { url: string }; run: Run; section: Section; day: number }) {
  const ref = useRef<HTMLIFrameElement>(null)
  // a primeira carga usa a query; trocas de dia/seção vão por postMessage (sem recarregar o Vite)
  const [src] = useState(() => `${root.url.replace(/\/+$/, '')}/preview/runs/${encodeURIComponent(run.id)}?day=${day}&section=${section}`)
  const origin = new URL(root.url, window.location.href).origin
  const current = useRef<CardsMessage>({ type: 'nxtag:cards', day, section })
  current.current = { type: 'nxtag:cards', day, section }
  useEffect(() => {
    ref.current?.contentWindow?.postMessage(current.current, origin)
  }, [origin, day, section])
  // o iframe avisa quando montou: reenvia o estado (trocas feitas enquanto ele carregava)
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === origin && e.source === ref.current?.contentWindow && (e.data as { type?: string })?.type === 'nxtag:cards-ready')
        ref.current?.contentWindow?.postMessage(current.current, origin)
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [origin])
  return <iframe ref={ref} title={`cards do worktree ${root.root}`} src={src} className="block h-full w-full border-0" />
}

export function RunCards({ run, plan, section, day }: { run: Run; plan: CheckedPlan; section: Section; day: number }) {
  const { root, error } = useCardsRoot(run.id)
  const worktree = root?.kind === 'worktree' && root.url ? (root as CardsRoot & { url: string }) : null

  return (
    <div>
      {worktree ? (
        <div className="phone-frame relative h-[780px] w-[390px] shrink-0 overflow-hidden rounded-[2.2rem] border-[6px] border-[#222] bg-background shadow-2xl shadow-black/60">
          {worktree.ready ? (
            <PreviewFrame root={worktree} run={run} section={section} day={day} />
          ) : (
            <div className="p-6 text-[15px] text-muted-foreground">subindo os cards do worktree…</div>
          )}
        </div>
      ) : root || error ? (
        <PhoneFrame>
          <CardsBody run={run} plan={plan} section={section} day={day} />
        </PhoneFrame>
      ) : (
        <PhoneFrame>
          <div className="p-6 text-[15px] text-muted-foreground">carregando…</div>
        </PhoneFrame>
      )}
      <div className="mt-2 space-y-0.5 text-center text-xs text-muted-foreground">
        <div>
          <span className="font-mono">@nxt/workouts-core</span> WorkoutView ·{' '}
          {root?.kind === 'worktree' ? <span className="text-warn">🔧 worktree {root.workId}</span> : <span className="text-ok">main</span>}
        </div>
        <div className="truncate font-mono" title={root?.root}>
          {root?.root ?? import.meta.env.VITE_NXT_APP_ROOT}
        </div>
        {section !== 'workouts' && <div className="text-warn">o app hoje só lê `workouts` do parsed_data; {sectionLabel[section]} é prévia</div>}
        {root?.warning && <div className="text-warn">{root.warning}</div>}
        {error && <div className="text-bad">sem a raiz dos cards ({error}) — mostrando a main</div>}
      </div>
    </div>
  )
}
