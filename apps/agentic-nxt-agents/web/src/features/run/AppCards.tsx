// Os cards do treino: o `WorkoutView` REAL do app (nxt-app-workout/packages/workouts-core),
// resolvido pelo alias do vite.config.ts (NXT_APP_ROOT = main ou worktree). Mesma
// montagem da página do microciclo do white-label
// (`app/(app)/workout/microcycle/[microcycleId]/[sessionDay]/page.tsx`): `withDisplayNames`
// nos exercícios e o resto do `parsed_data` como veio — sem completar campo que o app não
// leria (ex.: `instructions` → `notes`), para o preview mostrar o que o aluno vê.
import { Component, type ReactNode } from 'react'
import { WorkoutView } from '@nxt/workouts-core/ui/WorkoutView'
import type { ParsedWorkout } from '@nxt/workouts-core/domain/workout-data'
import { withDisplayNames } from '@nxt-app/apps/white-label/src/shared/domain/exercise-display'
import type { PlanWorkout } from '~/lib/types'
import type { Problem } from './parsed'

const noop = async () => ({ success: true as const })

export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="phone-frame relative h-[780px] w-[390px] shrink-0 overflow-hidden rounded-[2.2rem] border-[6px] border-[#222] bg-background shadow-2xl shadow-black/60 max-md:h-auto max-md:min-h-[70vh] max-md:w-full max-md:rounded-none max-md:border-0 max-md:shadow-none">
      <div className="h-full overflow-y-auto max-md:h-auto">{children}</div>
    </div>
  )
}

export function FormatError({ title, problems }: { title: string; problems: Problem[] }) {
  return (
    <div role="alert" className="m-4 rounded-lg border border-bad/40 bg-bad/10 p-4 text-[13px]">
      <div className="mb-2 font-semibold text-bad">{title}</div>
      <ul className="space-y-1.5">
        {problems.slice(0, 12).map((p) => (
          <li key={`${p.path}-${p.message}`}>
            <span className="font-mono text-foreground">{p.path}</span>
            <span className="block text-foreground/80">{p.message}</span>
          </li>
        ))}
      </ul>
      {problems.length > 12 && <div className="mt-2 text-muted-foreground">+{problems.length - 12} problema(s)</div>}
    </div>
  )
}

/** Se o `WorkoutView` quebrar com este JSON, mostra o erro no lugar do card (a tela segue). */
class CardsBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null; key: string }> {
  state = { error: null as Error | null, key: this.props.resetKey }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { key: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }
  render() {
    if (this.state.error)
      return <FormatError title="O card do app quebrou com este treino" problems={[{ path: 'WorkoutView', message: this.state.error.message }]} />
    return this.props.children
  }
}

export function WorkoutCards({ workout, runId }: { workout: PlanWorkout; runId: string }) {
  // `json` do run = `microcycle.parsed_data`; o app lê como ParsedWorkout.
  const raw = workout as unknown as ParsedWorkout
  const parsed: ParsedWorkout = { ...raw, exercises: withDisplayNames(raw.exercises) }
  const key = `${runId}-${workout.sessionDay}-${workout.name}`
  return (
    <CardsBoundary resetKey={key}>
      <WorkoutView
        key={key}
        title={parsed.name ?? parsed.title ?? 'Treino'}
        subtitle={parsed.subtitle ?? null}
        workoutType={parsed.workoutType ?? parsed.type ?? 'forca'}
        durationMin={parsed.durationMinutes ?? parsed.duration_minutes ?? null}
        description={parsed.description ?? (parsed.exercises?.length ? null : 'Sem descrição cadastrada.')}
        entryMode={parsed.exercises?.length ? 'parsed' : 'text'}
        parsedWorkout={parsed}
        sessionDay={workout.sessionDay}
        isCompleted={false}
        completionTarget={{ type: 'microcycle', microcycleId: runId, sessionDay: workout.sessionDay }}
        onComplete={noop}
        onToggleExercise={noop}
      />
    </CardsBoundary>
  )
}
