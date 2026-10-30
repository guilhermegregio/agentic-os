// O que o código dos repos NXT não diz: a frase de cada produto, as telas do app e os
// cenários prontos (respostas da anamnese + add-ons) usados para simular o fluxo e
// pelo Lab para gerar no ar × trabalho.
import type { ProductId } from '@agentic-os/nxt-domain'

export interface Scenario {
  id: string
  label: string
  answers: Record<string, string | string[]>
  flags: { includeWarmup?: boolean; includeMobility?: boolean; mobilityMinutes?: 5 | 10 | 15 }
}

export const DESCRIPTIONS: Record<ProductId, string> = {
  'weight-training': 'Treino de academia em 6 semanas, por nível e lesão.',
  'strength-runners': 'Força e pliometria para quem corre, 2 ou 3 vezes por semana.',
  running: 'Planilha de corrida com ou sem prova marcada.',
}

export const appPaths = (id: ProductId) => [`/plan/${id}`, `/plan/${id}/preferences`]

const week4 = ['mon', 'tue', 'thu', 'fri']

export const SCENARIOS: Record<ProductId, Scenario[]> = {
  'weight-training': [
    { id: 'wt-ini-3x', label: 'Iniciante · 3x · 45-60 min', answers: { skillLevel: 'beginner', injury: 'none', weeklyDays: '3', availableDays: ['mon', 'wed', 'fri'], sessionTime: '45-60' }, flags: {} },
    { id: 'wt-ini-curada', label: 'Iniciante · lesão curada · 2x', answers: { skillLevel: 'beginner', injury: 'healed', weeklyDays: '2', availableDays: ['tue', 'thu'], sessionTime: '30-45' }, flags: { includeWarmup: true } },
    { id: 'wt-int-mob', label: 'Intermediário · 4x · com mobilidade', answers: { skillLevel: 'intermediate', injury: 'none', weeklyDays: '4', availableDays: week4, sessionTime: '45-60' }, flags: { includeMobility: true, mobilityMinutes: 10 } },
    {
      id: 'wt-adv-ombro',
      label: 'Avançado · lesão ativa no ombro · aquecimento + mobilidade',
      answers: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'], weeklyDays: '4', availableDays: week4, sessionTime: 'over-60' },
      flags: { includeWarmup: true, includeMobility: true, mobilityMinutes: 15 },
    },
    { id: 'wt-adv-joelho', label: 'Avançado · joelho com dor · 5x', answers: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['knee'], weeklyDays: '5', availableDays: ['mon', 'tue', 'wed', 'thu', 'fri'], sessionTime: 'over-60' }, flags: { includeWarmup: true } },
    { id: 'wt-adv-4x', label: 'Avançado · 4x · sem lesão', answers: { skillLevel: 'advanced', injury: 'none', weeklyDays: '4', availableDays: week4, sessionTime: 'over-60' }, flags: {} },
    { id: 'wt-curto', label: 'Pouco tempo · menos de 30 min', answers: { skillLevel: 'intermediate', injury: 'none', weeklyDays: '3', availableDays: ['tue', 'thu', 'sat'], sessionTime: 'under-30' }, flags: {} },
  ],
  'strength-runners': [
    { id: 'sr-ini-2x', label: 'Iniciante · 2x · sem prova', answers: { skillLevel: 'beginner', trainingGoal: 'injury-prevention', weeklyDays: '2', injury: 'none', hasCompetition: 'no' }, flags: {} },
    { id: 'sr-int-prova', label: 'Intermediário · 3x · com prova', answers: { skillLevel: 'intermediate', trainingGoal: 'performance', weeklyDays: '3', injury: 'none', hasCompetition: 'yes' }, flags: {} },
    { id: 'sr-elite', label: 'Elite · 3x (vira avançado)', answers: { skillLevel: 'elite', trainingGoal: 'strength-power', weeklyDays: '3', injury: 'none', hasCompetition: 'no' }, flags: {} },
    { id: 'sr-adv-joelho', label: 'Avançado · joelho curado', answers: { skillLevel: 'advanced', trainingGoal: 'performance', weeklyDays: '3', injury: 'healed', jointLimitation: ['knee'], hasCompetition: 'no' }, flags: {} },
  ],
  running: [
    { id: 'run-zero', label: 'Começar do zero · 3x', answers: { objetivo: 'zero', experiencia: 'nunca', frequencia: '3', tempoSessao: '30', modo: 'continuo', limitante: 'Muscular' }, flags: {} },
    { id: 'run-meia', label: 'Meia maratona · prova marcada · 4x', answers: { objetivo: 'meia', experiencia: '1a3', frequencia: '4', tempoSessao: '60', modo: 'prova', limitante: 'LT2' }, flags: {} },
    { id: 'run-5k', label: '5k/10k · contínuo · 5x', answers: { objetivo: '5k10k', experiencia: 'mais3', frequencia: '5', tempoSessao: '45', modo: 'continuo', limitante: 'VO2max' }, flags: {} },
  ],
}

/** Nome legível de um script/skill pelo id (`nxt-lift-advanced-lesao-script` → "avançado com lesão"). */
export function prettyGenerator(id: string): string {
  const words: Record<string, string> = {
    beginer: 'iniciante',
    iniciante: 'iniciante',
    intermediate: 'intermediário',
    intermediario: 'intermediário',
    advanced: 'avançado',
    avancado: 'avançado',
    lesao: 'com lesão',
    warmup: 'aquecimento',
    mobility: 'mobilidade',
    run: 'corrida',
    pace: 'pace',
    calculator: 'calculadora',
    strength: 'força',
    runners: 'para corredores',
  }
  return id
    .replace(/^nxt-/, '')
    .replace(/-script$/, '')
    .split('-')
    .filter((w) => w !== 'lift')
    .map((w) => words[w] ?? w)
    .join(' ')
}
