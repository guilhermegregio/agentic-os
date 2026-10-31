// Tipos mínimos dos módulos do nxt-app-workout usados aqui. O Vite resolve o código
// real por alias (NXT_APP_ROOT, variável por main/worktree); o tsc não tem como seguir
// um caminho que vem de env, e o código de lá é tipado com o tsconfig/TS dele — então
// declaramos só a superfície que consumimos (espelha WorkoutViewProps e ParsedWorkout).
declare module '@nxt/workouts-core/domain/workout-data' {
  export type ParsedExercise = {
    id?: string
    name: string
    sets?: number | string
    reps?: number | string
    rest?: number | string
    pse?: number
    rer?: number
    notes?: string
    video_url?: string
    videoUrl?: string
  }
  export type ParsedWorkout = {
    id?: string
    sessionDay?: number
    name?: string
    title?: string
    subtitle?: string
    workoutType?: string
    type?: string
    durationMinutes?: number
    duration_minutes?: number
    description?: string
    exercises: ParsedExercise[]
  }
}

declare module '@nxt/workouts-core/ui/WorkoutView' {
  import type { ComponentType } from 'react'
  import type { ParsedWorkout } from '@nxt/workouts-core/domain/workout-data'

  type CompletionTarget =
    | { type: 'program'; programWorkoutId: string }
    | { type: 'personal'; personalWorkoutId: string }
    | { type: 'microcycle'; microcycleId: string; sessionDay: number }
  type Result = { success: true } | { success: false; error?: string }

  export type WorkoutViewProps = {
    title: string
    subtitle?: string | null
    workoutType: string
    durationMin?: number | null
    description?: string | null
    entryMode: string
    parsedWorkout: ParsedWorkout | null
    videoReferences?: { id: string; title: string; url: string }[]
    sessionDay?: number
    resultType?: 'none' | 'time' | 'weight' | 'reps'
    isCompleted: boolean
    completionTarget: CompletionTarget
    rankingHref?: string
    completedExerciseIds?: string[]
    onComplete: (input: unknown) => Promise<Result>
    onToggleExercise?: (input: { target: CompletionTarget; exerciseId: string }) => Promise<Result>
    onError?: (message: string) => void
    onConclusionSuccess?: (isEditing: boolean, hasPoints: boolean) => void
    onPersisted?: () => void
  }
  export const WorkoutView: ComponentType<WorkoutViewProps>
}

declare module '@nxt-app/apps/white-label/src/shared/domain/exercise-display' {
  /** O white-label troca `name` por `name_br` antes de entregar ao WorkoutView. */
  export function withDisplayNames<T extends { name?: string | null; name_br?: string | null }>(exercises: readonly T[] | null | undefined): T[]
}
