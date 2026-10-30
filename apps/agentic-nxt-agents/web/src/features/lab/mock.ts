import type { LabCatalog } from './types'

export const catalog: LabCatalog = {
  targets: [
    { kind: 'script', id: 'nxt-lift-beginer-script', label: 'nxt-lift-beginer-script', group: 'script determinístico', addons: true },
    { kind: 'script', id: 'nxt-lift-beginer-lesao-script', label: 'nxt-lift-beginer-lesao-script', group: 'script determinístico', addons: true },
    { kind: 'script', id: 'nxt-lift-intermediate-script', label: 'nxt-lift-intermediate-script', group: 'script determinístico', addons: true },
    { kind: 'script', id: 'nxt-lift-intermediate-lesao-script', label: 'nxt-lift-intermediate-lesao-script', group: 'script determinístico', addons: true },
    { kind: 'script', id: 'nxt-lift-advanced-script', label: 'nxt-lift-advanced-script', group: 'script determinístico', addons: true },
    { kind: 'script', id: 'nxt-lift-advanced-lesao-script', label: 'nxt-lift-advanced-lesao-script', group: 'script determinístico', addons: true },
    { kind: 'mastra', id: 'treino-from-anamnese', label: 'treino-from-anamnese', group: 'workflow Mastra (local)', addons: true },
    { kind: 'mastra', id: 'treino-completo', label: 'treino-completo', group: 'workflow Mastra (local)', addons: true },
    { kind: 'mastra', id: 'generate-microcycle-weight-training-free', label: 'generate-microcycle-weight-training-free', group: 'workflow Mastra (local)', addons: false },
  ],
  sources: [
    { kind: 'main', label: 'main' },
    { kind: 'worktree', workId: 'w-014', label: 'w-014 · avançado lesão ombro', branch: 'feat/avancado-lesao-ombro' },
    { kind: 'worktree', workId: 'w-012', label: 'w-012 · mobility script', branch: 'feat/mobility-script' },
    { kind: 'worktree', workId: 'w-013', label: 'w-013 · anamnese wrist', branch: 'feat/anamnese-wrist' },
  ],
  presets: [
    { id: 'iniciante-3x', label: 'Iniciante 3x · 45-60', input: { anamnese: { skillLevel: 'beginner', weeklyDays: 3, availableDays: ['mon', 'wed', 'fri'], sessionTime: '45-60' } } },
    { id: 'inter-4x-mob', label: 'Intermediário 4x + mobility', input: { anamnese: { skillLevel: 'intermediate', weeklyDays: 4, availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: '45-60' }, includeMobility: true, mobilityMinutes: 10 } },
    { id: 'avancado-joelho', label: 'Avançado · joelho ativo', input: { anamnese: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['knee'], weeklyDays: 5, availableDays: ['mon', 'tue', 'wed', 'thu', 'fri'], sessionTime: 'over-60' } } },
    { id: 'avancado-ombro', label: 'Avançado · ombro (w-014)', input: { anamnese: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'], weeklyDays: 4, availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: 'over-60' }, includeWarmup: true, includeMobility: true, mobilityMinutes: 15 } },
    { id: 'curto-30', label: 'Pouco tempo · under-30', input: { anamnese: { skillLevel: 'intermediate', sessionTime: 'under-30', weeklyDays: 3, availableDays: ['tue', 'thu', 'sat'] } } },
  ],
}
