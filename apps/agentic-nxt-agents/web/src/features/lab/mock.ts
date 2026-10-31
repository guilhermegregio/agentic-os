// Mock do Lab: só responde quando o server não está no ar (ou com VITE_MOCK=1).
import type { ProductId } from '~/lib/types'
import type { CompareView, GenerateRequest, GenerateResponse, LabCatalog, MastraStatus, Preset, TargetOption } from './types'

const LIFT_DAYS = [2, 3, 4, 5, 6]
const wt = (id: string, label: string, kind: 'script' | 'mastra' = 'script', addons = true, weeks?: number, generatorId?: string): TargetOption => ({
  kind,
  id,
  label,
  group: kind === 'mastra' ? 'workflow completo (Mastra local)' : 'só o gerador (script)',
  addons,
  product: 'weight-training',
  ...(generatorId ? { generatorId } : {}),
  ...(weeks ? { weeks, constraints: { daysPerWeek: LIFT_DAYS, durations: [30, 45, 60, 75] } } : {}),
  cost: kind === 'script' ? { kind: 'zero' } : id === 'treino-from-anamnese' ? { kind: 'none' } : { kind: 'history', min: 0.31, median: 0.41, max: 0.58, runs: 12 },
})
const SR = { min: 4, max: 12, default: 8 }

export const catalog: LabCatalog = {
  targets: [
    wt('generate-microcycle-weight-training-free', 'Workflow completo da semana', 'mastra'),
    wt('treino-from-anamnese', 'treino-from-anamnese', 'mastra'),
    wt('nxt-lift-beginer-script', 'Script iniciante', 'script', true, 6, 'nxt-lift-iniciante'),
    wt('nxt-lift-beginer-lesao-script', 'Script iniciante com lesão', 'script', true, 6, 'nxt-lift-iniciante-lesao'),
    wt('nxt-lift-intermediate-script', 'Script intermediário', 'script', true, 5, 'nxt-lift-intermediario'),
    wt('nxt-lift-intermediate-lesao-script', 'Script intermediário com lesão', 'script', true, 5, 'nxt-lift-intermediario-lesao'),
    wt('nxt-lift-advanced-script', 'Script avançado', 'script', true, 6, 'nxt-lift-avancado'),
    wt('nxt-lift-advanced-lesao-script', 'Script avançado com lesão', 'script', true, 6, 'nxt-lift-avancado-lesao'),
    { kind: 'mastra', id: 'generate-microcycle-strength-runners-free', label: 'Workflow completo da semana', group: 'workflow completo (Mastra local)', addons: false, product: 'strength-runners', weeks: SR, constraints: { daysPerWeek: [2, 3], durations: [30, 45, 60, 90] }, cost: { kind: 'none' } },
    { kind: 'script', id: 'nxt-strength-runners-script', label: 'Script de força para corredores', group: 'só o gerador (script)', addons: false, product: 'strength-runners', generatorId: 'nxt-strength-runners', weeks: SR, constraints: { daysPerWeek: [2, 3], durations: [30, 45, 60, 90] }, cost: { kind: 'zero' } },
    { kind: 'mastra', id: 'generate-microcycle-running-free', label: 'Workflow completo da semana', group: 'workflow completo (Mastra local)', addons: false, product: 'running', weeks: 'race', cost: { kind: 'history', min: 0.22, median: 0.29, max: 0.35, runs: 4 } },
    { kind: 'script', id: 'nxt-run-script', label: 'Script de corrida', group: 'só o gerador (script)', addons: false, product: 'running', generatorId: 'nxt-run', weeks: 'race', cost: { kind: 'zero' } },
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

export const mastraMock: MastraStatus = { root: '~/code/nxtapp-vps', ok: true, problems: [] }

// No mock, qualquer geração "devolve" o run real mais parecido.
export function generateMock(req: GenerateRequest): GenerateResponse {
  const n = req.batch ? Math.max(1, req.batch.scenarios.length) * req.batch.semanas.length * (req.batch.compareWithMain ? 2 : 1) : 1
  const id = req.target.kind === 'mastra' ? 'run-0142' : req.input.anamnese.skillLevel === 'intermediate' ? 'run-0137' : 'run-0139'
  return { runIds: Array.from({ length: n }, () => id), ...(req.batch?.compareWithMain ? { compareId: 'cmp-mock' } : {}), ...(req.batch?.cycle ? { cycleId: 'cyc-0007' } : {}) }
}

export function compareMock(id: string): CompareView {
  return {
    id,
    product: 'weight-training',
    workId: 'w-014',
    target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
    createdAt: new Date().toISOString(),
    rows: [
      { scenario: { id: 'wt-adv-ombro', label: 'Avançado · ombro com dor · aquecimento + mobilidade' }, semana: 1, main: { runId: 'run-0139', status: 'ok', score: 0.78 }, work: { runId: 'run-0142', status: 'ok', score: 0.94, workId: 'w-014' }, verdict: 'melhorou', identical: false },
      { scenario: { id: 'wt-adv-joelho', label: 'Avançado · joelho com dor · 5x' }, semana: 1, main: { runId: 'run-0139', status: 'ok', score: 0.92 }, work: { runId: 'run-0142', status: 'ok', score: 0.85, workId: 'w-014' }, verdict: 'piorou', identical: false },
      { scenario: { id: 'wt-adv-4x', label: 'Avançado · 4x · sem lesão' }, semana: 1, main: { runId: 'run-0139', status: 'ok', score: 1 }, work: { runId: 'run-0139', status: 'ok', score: 1, workId: 'w-014' }, verdict: 'igual', identical: true },
    ],
    counts: { melhorou: 1, piorou: 1, igual: 1, diferente: 0, pendente: 0, falhou: 0 },
  }
}

export const presetsMock = (product: ProductId): Preset[] =>
  product === 'weight-training'
    ? [{ id: 'spec-anamnese', label: 'specs/anamnese.json (exemplo do Mastra)', product, source: 'spec', flags: {}, answers: { skillLevel: 'beginner', strengthFrequency: 'none', injury: 'none', jointLimitation: ['other', 'spine', 'ankle', 'shoulder', 'hip', 'knee'], sessionTime: 'under-30', weeklyDays: '6', availableDays: ['mon', 'tue', 'wed', 'fri', 'sat', 'sun'] } }]
    : []
