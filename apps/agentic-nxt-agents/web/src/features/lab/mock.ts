import type { LabCatalog, TargetOption } from './types'

const wt = (id: string, label: string, kind: 'script' | 'mastra' = 'script', addons = true): TargetOption => ({ kind, id, label, group: kind === 'mastra' ? 'workflow completo (Mastra local)' : 'só o gerador (script)', addons, product: 'weight-training' })

export const catalog: LabCatalog = {
  targets: [
    wt('generate-microcycle-weight-training-free', 'Workflow completo da semana', 'mastra'),
    wt('treino-from-anamnese', 'treino-from-anamnese', 'mastra'),
    wt('nxt-lift-beginer-script', 'Script iniciante'),
    wt('nxt-lift-beginer-lesao-script', 'Script iniciante com lesão'),
    wt('nxt-lift-intermediate-script', 'Script intermediário'),
    wt('nxt-lift-intermediate-lesao-script', 'Script intermediário com lesão'),
    wt('nxt-lift-advanced-script', 'Script avançado'),
    wt('nxt-lift-advanced-lesao-script', 'Script avançado com lesão'),
    { kind: 'mastra', id: 'generate-microcycle-strength-runners-free', label: 'Workflow completo da semana', group: 'workflow completo (Mastra local)', addons: false, product: 'strength-runners' },
    { kind: 'script', id: 'nxt-strength-runners-script', label: 'Script de força para corredores', group: 'só o gerador (script)', addons: false, product: 'strength-runners' },
    { kind: 'mastra', id: 'generate-microcycle-running-free', label: 'Workflow completo da semana', group: 'workflow completo (Mastra local)', addons: false, product: 'running' },
    { kind: 'script', id: 'nxt-run-script', label: 'Script de corrida', group: 'só o gerador (script)', addons: false, product: 'running' },
  ],
  sources: [
    { kind: 'main', label: 'No ar (main)' },
    { kind: 'worktree', workId: 'w-014', label: 'w-014 · ombro no avançado com lesão', branch: 'feat/avancado-lesao-ombro', product: 'weight-training' },
    { kind: 'worktree', workId: 'w-013', label: 'w-013 · limitação “punho”', branch: 'feat/anamnese-wrist', product: 'weight-training' },
    { kind: 'worktree', workId: 'w-012', label: 'w-012 · mobilidade vira script', branch: 'feat/mobility-script', product: 'weight-training' },
    { kind: 'worktree', workId: 'w-016', label: 'w-016 · preferências corrigidas', branch: 'fix/sr-preferences', product: 'strength-runners' },
    { kind: 'worktree', workId: 'w-010', label: 'w-010 · 120 min por sessão', branch: 'feat/run-120min', product: 'running' },
  ],
}
