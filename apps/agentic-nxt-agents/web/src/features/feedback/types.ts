// Espelha `server/quality/types.ts` (RunFeedback): mudou lá, muda aqui.
export type Rating = { score: number; comment: string }

export type RunFeedback = {
  runId: string
  run: Rating
  /** Por `sessionDay` (chave "1"…"7" no JSON). */
  days: Record<number, Rating>
  exercises: Record<string, Rating>
  updatedAt?: string
  sentToAgentAt?: string
  sentToWork?: string
}

export type SendResult = { workId: string; sentAt: string; sessionId?: string }

export type RerunResult = { runId: string; previousId: string; seed: number }
