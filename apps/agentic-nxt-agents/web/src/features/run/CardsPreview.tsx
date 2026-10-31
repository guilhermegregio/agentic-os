// Página que o Vite de preview de um worktree serve dentro do iframe da tela Run: só os
// cards, com os componentes desta raiz (NXT_APP_ROOT do Vite que a serve). Dia e seção
// vêm da query na primeira carga e depois por postMessage da tela Run.
import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { FormatError } from './AppCards'
import { getRun } from './api'
import { checkPlan, SECTIONS, type Section } from './parsed'
import { CardsBody } from './RunCards'
import type { CardsMessage } from './types'
import { useApi } from '~/lib/use-api'

export function CardsPreview() {
  const { id = '' } = useParams()
  const [q] = useSearchParams()
  const { data: run, error } = useApi(() => getRun(id), [id])
  const [day, setDay] = useState(() => Number(q.get('day')) || 1)
  const [section, setSection] = useState<Section>(() => (SECTIONS.includes(q.get('section') as Section) ? (q.get('section') as Section) : 'workouts'))
  const plan = useMemo(() => (run ? checkPlan(run.json) : null), [run])

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data as CardsMessage
      if (e.source !== window.parent || m?.type !== 'nxtag:cards') return
      setDay(m.day)
      setSection(m.section)
    }
    window.addEventListener('message', onMsg)
    window.parent.postMessage({ type: 'nxtag:cards-ready' }, '*')
    return () => window.removeEventListener('message', onMsg)
  }, [])

  if (error) return <FormatError title="Não deu para abrir o run" problems={[{ path: `GET /api/runs/${id}`, message: error }]} />
  if (!run || !plan) return <div className="p-6 text-[15px] text-muted-foreground">carregando…</div>
  return (
    <div className="h-screen overflow-y-auto bg-background">
      <CardsBody run={run} plan={plan} section={section} day={day} />
    </div>
  )
}
