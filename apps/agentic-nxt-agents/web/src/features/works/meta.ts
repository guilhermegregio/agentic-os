import type { Tone } from '~/components/ui'
import type { WorkKind, WorkStatus } from './types'

export const statusMeta: Record<WorkStatus, { label: string; tone: Tone; pulse?: boolean }> = {
  working: { label: 'working', tone: 'info', pulse: true },
  'waiting-human': { label: 'waiting-human', tone: 'warn', pulse: true },
  idle: { label: 'idle', tone: 'muted' },
  stale: { label: 'stale', tone: 'bad' },
  'ready-to-validate': { label: 'ready-to-validate', tone: 'ok' },
}

export const kindMeta: Record<WorkKind, { label: string; tone: Tone }> = {
  'novo-agent': { label: 'novo-agent', tone: 'accent' },
  'atualizar-agent': { label: 'atualizar-agent', tone: 'info' },
  anamnese: { label: 'anamnese', tone: 'warn' },
  'skill→script': { label: 'skill→script', tone: 'ok' },
  sync: { label: 'sync', tone: 'muted' },
}
