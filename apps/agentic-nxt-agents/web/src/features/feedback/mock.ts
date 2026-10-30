import type { RunFeedback } from './types'

export const feedbacks: Record<string, RunFeedback> = {
  'run-0142': {
    runId: 'run-0142',
    run: { score: 4, comment: 'Estrutura boa; D2 e D4 estouram o tempo alvo.' },
    days: { 2: { score: 3, comment: 'Duas Cadeiras Extensoras no mesmo dia (B e D).' } },
    exercises: { 'ex-52': { score: 2, comment: 'Ab Wheel 5x10 no meio do lower pesado não faz sentido.' } },
  },
}

export const emptyFeedback = (runId: string): RunFeedback => ({ runId, run: { score: 0, comment: '' }, days: {}, exercises: {} })
