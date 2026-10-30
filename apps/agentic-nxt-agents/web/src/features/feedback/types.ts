export type Rating = { score: number; comment: string }

export type RunFeedback = {
  runId: string
  run: Rating
  days: Record<number, Rating>
  exercises: Record<string, Rating>
  sentToAgentAt?: string
}
