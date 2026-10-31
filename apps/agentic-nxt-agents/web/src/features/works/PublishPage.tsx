import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { DenyNote, GuardBtn, RoleBadge, useAccess } from '~/components/access'
import { Badge, Btn, Card, Loading, Stepper } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { PRODUCTS, REPOS } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { getWork } from './api'
import { buildRecipes, publishLog, rollbackLog, type LogLine, type Recipe } from './publish'

type Phase = 'receita' | 'dry' | 'confirmar' | 'publicando' | 'no-ar' | 'desfazendo' | 'desfeito'

const PHASES = ['Receita', 'Dry-run', 'Confirmar', 'Publicando', 'Resultado'] as const
const phaseIndex: Record<Phase, number> = { receita: 1, dry: 2, confirmar: 3, publicando: 4, 'no-ar': 5, desfazendo: 5, desfeito: 5 }

/** Toca um log mock linha a linha (no real: SSE `/api/works/:id/publish/events`). */
function usePlayer() {
  const [lines, setLines] = useState<LogLine[]>([])
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const play = (gen: Generator<LogLine>, onEnd: () => void) => {
    const all = [...gen]
    all.forEach((l, i) =>
      timers.current.push(
        setTimeout(() => {
          setLines((xs) => [...xs, l])
          if (i === all.length - 1) onEnd()
        }, l.at),
      ),
    )
  }
  return { lines, play, reset: () => setLines([]) }
}

export function PublishPage() {
  const { id = '' } = useParams()
  const { data: w } = useApi(() => getWork(id), [id])
  const { can, me } = useAccess()
  const [phase, setPhase] = useState<Phase>('receita')
  const [dryBusy, setDryBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const log = usePlayer()
  const recipes = useMemo(() => (w ? buildRecipes(w) : []), [w])
  const logBox = useRef<HTMLDivElement>(null)
  useEffect(() => logBox.current?.scrollTo({ top: logBox.current.scrollHeight }), [log.lines])

  if (!w) return <Loading />
  const product = PRODUCTS[w.product]
  const allowed = can('deploy')
  const ready = w.status === 'ready-to-ship' || phase !== 'receita'
  const done = new Set(log.lines.filter((l) => l.tone === 'ok' && l.step).map((l) => l.step!))
  const running = phase === 'publicando' ? [...log.lines].reverse().find((l) => l.tone === 'cmd')?.step : undefined

  const dryRun = () => {
    setDryBusy(true)
    setTimeout(() => {
      setDryBusy(false)
      setPhase('dry')
    }, 900)
  }
  const publish = () => {
    setPhase('publicando')
    setStartedAt(Date.now())
    log.reset()
    log.play(publishLog(recipes), () => setPhase('no-ar'))
  }
  const rollback = () => {
    setPhase('desfazendo')
    log.play(rollbackLog(recipes), () => setPhase('desfeito'))
  }

  return (
    <>
      <div className="mb-4">
        <Link to={`/works/${w.id}`} className="text-[13px] text-muted-foreground hover:text-foreground">
          ← {w.id}
        </Link>
        <h1 className="mt-1 font-display text-[24px] font-bold md:text-[28px]">🚀 Publicar · {w.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <Badge tone="info">
            {product.icon} {product.name}
          </Badge>
          {w.ship && (
            <span>
              validado por {w.ship.approvedBy} {ago(w.ship.approvedAt)}
            </span>
          )}
          <span>·</span>
          {recipes.map((r) => (
            <Badge key={r.repo}>{REPOS[r.repo].label}</Badge>
          ))}
        </div>
      </div>

      {!allowed && (
        <div role="alert" className="mb-4 rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-[15px]">
          <b className="text-bad">🔒 Publicar é só para admin.</b> Seu acesso (<RoleBadge role={me.role} />) pode ver a receita, mas não rodar o dry-run nem publicar. O assistente também nunca publica — quem publica é
          um admin, por esta receita.
        </div>
      )}
      {!ready && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-[15px] text-warn">
          Este trabalho ainda não está em “Pronto p/ produção”: valide primeiro.
        </div>
      )}

      <section className="mb-5 rounded-lg border border-border bg-card px-4 py-3 md:px-5">
        <div className="max-md:hidden">
          <Stepper steps={PHASES} current={phaseIndex[phase]} />
        </div>
        <div className="md:hidden">
          <div className="mb-1.5 text-[13px]">
            <b>
              {phaseIndex[phase]}/{PHASES.length} · {PHASES[phaseIndex[phase] - 1]}
            </b>
          </div>
          <Stepper steps={PHASES} current={phaseIndex[phase]} compact />
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_520px]">
        <div className="space-y-4">
          <p className="text-[15px] text-muted-foreground">
            A receita é fixa por repo: sempre os mesmos passos, na mesma ordem{recipes.length > 1 ? ' (o Mastra antes do app, para ele já aceitar o que o app vai oferecer)' : ''}. Se um passo falhar, a publicação para ali.
          </p>
          {recipes.map((r, i) => (
            <RecipeCard key={r.repo} n={i + 1} recipe={r} showCmds={phase !== 'receita'} done={done} running={running} />
          ))}
        </div>

        <div className="space-y-4 lg:sticky lg:top-4">
          {phase === 'receita' && (
            <Card title="1 · Ensaiar (dry-run)">
              <p className="text-[15px] text-muted-foreground">Mostra os comandos exatos e confere se cada passo vai passar — sem mudar nada.</p>
              <div className="mt-3">
                <GuardBtn cap="deploy" variant="primary" className="w-full" disabled={dryBusy || !ready} onClick={dryRun}>
                  {dryBusy ? 'ensaiando…' : 'rodar dry-run'}
                </GuardBtn>
              </div>
            </Card>
          )}

          {(phase === 'dry' || phase === 'confirmar') && (
            <>
              <Card title="Dry-run: tudo certo para publicar">
                <ul className="space-y-1.5 text-[15px]">
                  {recipes.flatMap((r) =>
                    r.steps
                      .filter((s) => s.check)
                      .map((s) => (
                        <li key={s.id} className="flex items-start gap-2">
                          <span className="text-ok">✓</span>
                          <span>
                            {s.check} <span className="text-[13px] text-muted-foreground">· {REPOS[r.repo].label}</span>
                          </span>
                        </li>
                      )),
                  )}
                </ul>
                <p className="mt-3 text-[13px] text-muted-foreground">Os comandos aparecem em cada passo, ao lado.</p>
              </Card>
              <Card title="2 · Confirmar">
                <p className="text-[15px]">
                  Isso coloca no ar para <b>todos os alunos de {product.name}</b>. Para confirmar, digite o nome do produto:
                </p>
                <input
                  value={typed}
                  onChange={(e) => {
                    setTyped(e.target.value)
                    setPhase('confirmar')
                  }}
                  placeholder={product.name}
                  disabled={!allowed}
                  className="mt-2 h-11 w-full rounded-md border border-input bg-background px-3 text-[15px] outline-none focus:border-ring"
                  aria-label="nome do produto para confirmar"
                />
                <GuardBtn cap="deploy" variant="primary" className="mt-3 h-11 w-full" disabled={typed.trim() !== product.name} onClick={publish}>
                  🚀 publicar {product.name} agora
                </GuardBtn>
                <Btn variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setPhase('receita')}>
                  voltar
                </Btn>
              </Card>
            </>
          )}

          {(phase === 'no-ar' || phase === 'desfeito') && (
            <Card title={phase === 'no-ar' ? 'Resultado' : 'Desfeito'}>
              {phase === 'no-ar' ? (
                <>
                  <div className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2.5 text-[15px]">
                    <b className="text-ok">✓ {product.name} está no ar.</b> {w.id} passou para “No ar”. Levou {startedAt ? Math.max(1, Math.round((Date.now() - startedAt) / 1000)) : '—'} s.
                  </div>
                  <ul className="mt-3 space-y-1 text-[13px] text-muted-foreground">
                    {recipes.map((r) => (
                      <li key={r.repo}>
                        {REPOS[r.repo].label}: main <span className="font-mono text-foreground">8d41e07</span> → {r.target}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 border-t border-border pt-3">
                    <div className="text-[15px] font-semibold">Algo errado?</div>
                    <p className="text-[13px] text-muted-foreground">Desfazer volta cada repo para a versão anterior (na ordem inversa) e republica.</p>
                    <GuardBtn cap="deploy" variant="danger" className="mt-2 w-full" onClick={rollback}>
                      ↶ desfazer (rollback)
                    </GuardBtn>
                  </div>
                </>
              ) : (
                <div className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2.5 text-[15px]">
                  <b className="text-warn">↶ Voltou para a versão anterior.</b> {w.id} volta para “Pronto p/ produção”; peça a correção no trabalho antes de publicar de novo.
                </div>
              )}
            </Card>
          )}

          {log.lines.length > 0 && (
            <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-[#0b0b0b]">
              <header className="flex items-center justify-between border-b border-border px-3 py-2 text-[13px]">
                <span className="font-semibold">{phase === 'publicando' ? 'publicando…' : phase === 'desfazendo' ? 'desfazendo…' : 'log'}</span>
                {(phase === 'publicando' || phase === 'desfazendo') && <span className="animate-pulse text-info">● ao vivo</span>}
              </header>
              <div ref={logBox} className="max-h-[420px] overflow-y-auto p-3 font-mono text-[12px] leading-relaxed">
                {log.lines.map((l, i) => (
                  <div
                    key={i}
                    className={cx(
                      'whitespace-pre-wrap break-all',
                      l.tone === 'ok' && 'text-ok',
                      l.tone === 'bad' && 'text-bad',
                      l.tone === 'warn' && 'text-warn',
                      l.tone === 'cmd' && 'text-info',
                      l.tone === 'muted' && 'text-muted-foreground',
                    )}
                  >
                    {l.text}
                  </div>
                ))}
              </div>
            </section>
          )}
          {!allowed && <DenyNote cap="deploy" className="block text-center" />}
        </div>
      </div>
    </>
  )
}

function RecipeCard({ n, recipe, showCmds, done, running }: { n: number; recipe: Recipe; showCmds: boolean; done: Set<string>; running?: string }) {
  return (
    <Card
      title={
        <span>
          <span className="text-muted-foreground">{n}.</span> {recipe.title}
        </span>
      }
      actions={<span className="text-[13px] text-muted-foreground">→ {recipe.target}</span>}
    >
      <ol className="space-y-2.5">
        {recipe.steps.map((s, i) => {
          const ok = done.has(s.id)
          const now = running === s.id && !ok
          return (
            <li key={s.id} className="flex gap-3">
              <span
                className={cx(
                  'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold',
                  ok ? 'border-ok bg-ok/20 text-ok' : now ? 'animate-pulse border-info text-info' : 'border-border text-muted-foreground',
                )}
              >
                {ok ? '✓' : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px]">{s.label}</div>
                {s.why && <div className="text-[13px] text-muted-foreground">{s.why}</div>}
                {showCmds && <div className="mt-1 break-all rounded bg-background px-2 py-1 font-mono text-[12px] text-info">$ {s.cmd}</div>}
              </div>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
