// Spike dos cards: o `WorkoutView` REAL do app (nxt-app-workout/packages/workouts-core),
// resolvido pelo alias do vite.config.ts. Mesmas props que o white-label passa na
// página do microciclo; callbacks no-op (aqui ninguém conclui treino).
import { WorkoutView } from '@nxt/workouts-core/ui/WorkoutView'
import type { ParsedWorkout } from '@nxt/workouts-core/domain/workout-data'
import type { PlanWorkout } from '~/lib/types'

const noop = async () => ({ success: true as const })

export function AppCards({ workout, runId }: { workout: PlanWorkout; runId: string }) {
  // `json` do Mastra = `microcycle.parsed_data`; o app lê como ParsedWorkout.
  const parsed = workout as unknown as ParsedWorkout
  return (
    <div className="phone-frame relative h-[780px] w-[390px] shrink-0 overflow-hidden rounded-[2.2rem] border-[6px] border-[#222] bg-background shadow-2xl shadow-black/60">
      <div className="h-full overflow-y-auto">
        <WorkoutView
          key={`${runId}-${workout.sessionDay}-${workout.name}`}
          title={parsed.name ?? 'Treino'}
          subtitle={parsed.subtitle ?? null}
          workoutType={parsed.workoutType ?? parsed.type ?? 'forca'}
          durationMin={parsed.durationMinutes ?? null}
          entryMode={parsed.exercises?.length ? 'parsed' : 'text'}
          parsedWorkout={parsed}
          sessionDay={workout.sessionDay}
          isCompleted={false}
          completionTarget={{ type: 'microcycle', microcycleId: runId, sessionDay: workout.sessionDay }}
          onComplete={noop}
          onToggleExercise={noop}
        />
      </div>
    </div>
  )
}
