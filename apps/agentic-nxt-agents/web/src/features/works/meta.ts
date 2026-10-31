import type { Tone } from '~/components/ui'
import type { ImpactPlace, WorkKind, WorkStatus } from './types'

/** Status em linguagem simples (o id técnico fica no tooltip). */
export const statusMeta: Record<WorkStatus, { label: string; tone: Tone; pulse?: boolean }> = {
  working: { label: 'assistente trabalhando', tone: 'info', pulse: true },
  'waiting-human': { label: 'esperando você', tone: 'warn', pulse: true },
  idle: { label: 'pausado', tone: 'muted' },
  stale: { label: 'parado há dias', tone: 'bad' },
  'ready-to-validate': { label: 'pronto para você validar', tone: 'ok', pulse: true },
  'ready-to-ship': { label: 'pronto p/ produção', tone: 'accent' },
  published: { label: 'no ar', tone: 'ok' },
}

export const kindMeta: Record<WorkKind, { label: string; tone: Tone }> = {
  'novo-agent': { label: 'novo gerador', tone: 'accent' },
  'atualizar-agent': { label: 'ajuste no gerador', tone: 'info' },
  anamnese: { label: 'anamnese', tone: 'warn' },
  'skill→script': { label: 'skill → script', tone: 'ok' },
  sync: { label: 'conserto', tone: 'muted' },
  regras: { label: 'regras', tone: 'accent' },
  'novo-produto': { label: 'produto novo', tone: 'accent' },
}

export const placeLabel: Record<ImpactPlace, string> = {
  anamnese: 'Anamnese',
  preferencias: 'Preferências do plano',
  resumo: 'Resumo do plano',
  mastra: 'Mastra',
  skill: 'Skill',
  script: 'Script',
  cards: 'Cards do app',
}
