// Produtos com fluxo real: workflows do Mastra (nxtapp-vps/apps/nxt-agents/src/mastra/workflows)
// e pipelines do n8n (nxt-app-workout/apps/n8n-workflows/workflows). Notas/testes são mock.
import { daysAgo, hoursAgo } from '~/mock/clock'
import { details } from '~/features/works/mock'
import { questionsHealth } from '~/features/sync/questions.mock'
import type { ProductId } from '~/lib/types'
import type { Flow, Generator, Product, Scenario, TestRow } from './types'

const lvl = (skillLevel: string, injury?: string[]) => ({ skillLevel: [skillLevel], ...(injury ? { injury } : {}) })

const flows: Record<ProductId, Flow> = {
  'weight-training': {
    workflow: 'generate-microcycle-weight-training-free',
    trigger: 'n8n · nxt-app-weight-training-free-04-microcycle-generate',
    note: 'O Mastra gera a musculação primeiro e encaixa aquecimento e mobilidade depois; no treino que o aluno vê a ordem é Aquecimento → Exercícios → Mobilidade.',
    nodes: [
      { id: 'app', kind: 'app', label: 'Aluno responde a anamnese', description: 'Ou altera depois em Preferências do plano. As respostas ficam em anamneses.answers.', tech: 'white-label · StudentAnamneseForm (weight-training) · /plan/weight-training/preferences', touchedBy: ['w-013'] },
      { id: 'n8n', kind: 'n8n', label: 'n8n agenda a semana', description: 'A cada semana do plano, pede ao Mastra o treino da semana.', tech: 'nxt-app-weight-training-free-04-microcycle-generate' },
      { id: 'parse', kind: 'step', label: 'Lê e confere as respostas', description: 'Se uma resposta não for reconhecida, a geração para aqui com erro.', tech: 'parse-anamnese · AnamneseSchema + mapAnamnese', touchedBy: ['w-013'] },
      {
        id: 'gerar',
        kind: 'branch',
        label: 'Escolhe o gerador de musculação',
        description: 'Pelo nível e pela lesão ativa.',
        tech: 'gerar-treino-script · scriptPort.generateBase(nivel)',
        branches: [
          { label: 'Iniciante com lesão', target: 'nxt-lift-beginer-lesao-script', when: lvl('beginner', ['active']) },
          { label: 'Iniciante', target: 'nxt-lift-beginer-script', when: lvl('beginner') },
          { label: 'Intermediário com lesão', target: 'nxt-lift-intermediate-lesao-script', when: lvl('intermediate', ['active']) },
          { label: 'Intermediário', target: 'nxt-lift-intermediate-script', when: lvl('intermediate') },
          { label: 'Avançado com lesão', target: 'nxt-lift-advanced-lesao-script', when: lvl('advanced', ['active']), touchedBy: ['w-014'] },
          { label: 'Avançado', target: 'nxt-lift-advanced-script', when: lvl('advanced') },
        ],
      },
      { id: 'warmup', kind: 'addon', label: 'Aquecimento', description: 'Só quando o aquecimento está ligado.', tech: 'aplicar-warmup-script · nxt-lift-warmup-script', onlyIf: 'includeWarmup' },
      { id: 'mobility', kind: 'addon', label: 'Mobilidade', description: '5, 10 ou 15 minutos no fim da sessão.', tech: 'aplicar-mobility-script · nxt-lift-mobility-script', onlyIf: 'includeMobility', touchedBy: ['w-012'] },
      { id: 'json', kind: 'output', label: 'Formata para o app', description: 'Transforma o texto do treino nos dados que os cards leem.', tech: 'to-json · treino-parser.ts → parsed_data' },
      { id: 'persist', kind: 'output', label: 'Salva a semana', description: 'Grava o treino da semana do aluno.', tech: 'persist · microcycle (raw_output + parsed_data)' },
      { id: 'cards', kind: 'app', label: 'Aluno vê os cards', description: 'Os mesmos cards que aparecem na tela Run.', tech: '@nxt/workouts-core · WorkoutView' },
    ],
  },
  'strength-runners': {
    workflow: 'generate-microcycle-strength-runners-free',
    trigger: 'n8n · nxt-app-strength-runners-v2-04-microcycle-generate (HTTP → Mastra)',
    nodes: [
      { id: 'app', kind: 'app', label: 'Aluno responde a anamnese', description: 'Ou altera depois em Preferências do plano.', tech: 'white-label · StudentAnamneseForm (strength-runners) · /plan/strength-runners/preferences', touchedBy: ['w-016'] },
      { id: 'n8n', kind: 'n8n', label: 'n8n agenda a semana', description: 'Chama o Mastra por HTTP; não usa mais IA desde 12/08.', tech: 'nxt-app-strength-runners-v2-04-microcycle-generate' },
      { id: 'parse', kind: 'step', label: 'Lê e confere as respostas', description: 'Respostas fora da lista param a geração.', tech: 'parse-anamnese · StrengthRunnersAnamneseSchema' },
      {
        id: 'gerar',
        kind: 'branch',
        label: 'Gera a força para corredores',
        description: 'Um gerador só; o nível muda volume e complexidade.',
        tech: 'gerar-treino · nxt-strength-runners-script (LEVEL_MAP)',
        branches: [
          { label: 'Nível iniciante', target: 'nxt-strength-runners-script · beginner', when: { skillLevel: ['beginner'] } },
          { label: 'Nível intermediário', target: 'nxt-strength-runners-script · intermediate', when: { skillLevel: ['intermediate'] } },
          { label: 'Nível avançado (elite também)', target: 'nxt-strength-runners-script · advanced', when: { skillLevel: ['advanced', 'elite'] }, touchedBy: ['w-009'] },
        ],
      },
      { id: 'json', kind: 'output', label: 'Formata para o app', description: 'O próprio script já devolve os dados dos cards.', tech: 'to-json · microcycle → parsed_data' },
      { id: 'persist', kind: 'output', label: 'Salva a semana', description: 'Grava o treino e a fase da semana.', tech: 'persist · microcycle (phase_db)' },
      { id: 'cards', kind: 'app', label: 'Aluno vê os cards', description: '', tech: '@nxt/workouts-core · WorkoutView' },
    ],
  },
  running: {
    workflow: 'generate-microcycle-running-free',
    trigger: 'n8n · nxt-app-running-04-microcycle-generate',
    nodes: [
      { id: 'app', kind: 'app', label: 'Aluno responde a anamnese', description: 'Ou altera depois em Preferências do plano.', tech: 'white-label · RunningAnamneseForm · /plan/running/preferences' },
      { id: 'n8n', kind: 'n8n', label: 'n8n agenda a semana', description: '', tech: 'nxt-app-running-04-microcycle-generate' },
      {
        id: 'gerar',
        kind: 'branch',
        label: 'Gera a corrida',
        description: 'Com prova: regressivo até a data, com taper. Sem prova: evolução contínua.',
        tech: 'gerar-treino-running-script · nxt-run-script',
        branches: [
          { label: 'Modo prova', target: 'nxt-run-script · prova', when: { modo: ['prova'] } },
          { label: 'Evolução contínua', target: 'nxt-run-script · continuo', when: { modo: ['continuo'] } },
        ],
      },
      { id: 'persist', kind: 'output', label: 'Salva a semana', description: '', tech: 'persist · microcycle' },
      { id: 'cards', kind: 'app', label: 'Aluno vê os cards de corrida', description: 'RunningWorkoutView vive no white-label (prévia aqui é trabalho futuro).', tech: 'white-label · RunningWorkoutView' },
    ],
  },
}

const scenarios: Record<ProductId, Scenario[]> = {
  'weight-training': [
    { id: 'wt-ini-3x', label: 'Iniciante · 3x · 45-60 min', answers: { skillLevel: 'beginner', injury: 'none', weeklyDays: '3', availableDays: ['mon', 'wed', 'fri'], sessionTime: '45-60' }, flags: {} },
    { id: 'wt-ini-curada', label: 'Iniciante · lesão curada · 2x', answers: { skillLevel: 'beginner', injury: 'healed', weeklyDays: '2', availableDays: ['tue', 'thu'], sessionTime: '30-45' }, flags: { includeWarmup: true } },
    { id: 'wt-int-mob', label: 'Intermediário · 4x · com mobilidade', answers: { skillLevel: 'intermediate', injury: 'none', weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: '45-60' }, flags: { includeMobility: true, mobilityMinutes: 10 } },
    { id: 'wt-adv-ombro', label: 'Avançado · ombro com dor · aquecimento + mobilidade', answers: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['shoulder'], weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: 'over-60' }, flags: { includeWarmup: true, includeMobility: true, mobilityMinutes: 15 } },
    { id: 'wt-adv-joelho', label: 'Avançado · joelho com dor · 5x', answers: { skillLevel: 'advanced', injury: 'active', jointLimitation: ['knee'], weeklyDays: '5', availableDays: ['mon', 'tue', 'wed', 'thu', 'fri'], sessionTime: 'over-60' }, flags: { includeWarmup: true } },
    { id: 'wt-adv-4x', label: 'Avançado · 4x · sem lesão', answers: { skillLevel: 'advanced', injury: 'none', weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'], sessionTime: 'over-60' }, flags: {} },
    { id: 'wt-curto', label: 'Pouco tempo · menos de 30 min', answers: { skillLevel: 'intermediate', injury: 'none', weeklyDays: '3', availableDays: ['tue', 'thu', 'sat'], sessionTime: 'under-30' }, flags: {} },
  ],
  'strength-runners': [
    { id: 'sr-ini-2x', label: 'Iniciante · 2x · sem prova', answers: { skillLevel: 'beginner', trainingGoal: 'injury-prevention', weeklyDays: '2', injury: 'none', hasCompetition: 'no' }, flags: {} },
    { id: 'sr-int-prova', label: 'Intermediário · 3x · prova em 10 semanas', answers: { skillLevel: 'intermediate', trainingGoal: 'performance', weeklyDays: '3', injury: 'none', hasCompetition: 'yes' }, flags: {} },
    { id: 'sr-elite', label: 'Elite · 3x (vira avançado)', answers: { skillLevel: 'elite', trainingGoal: 'strength-power', weeklyDays: '3', injury: 'none', hasCompetition: 'no' }, flags: {} },
    { id: 'sr-adv-joelho', label: 'Avançado · joelho curado', answers: { skillLevel: 'advanced', trainingGoal: 'performance', weeklyDays: '3', injury: 'healed', jointLimitation: ['knee'], hasCompetition: 'no' }, flags: {} },
  ],
  running: [
    { id: 'run-zero', label: 'Começar do zero · 3x', answers: { objetivo: 'zero', experiencia: 'nunca', frequencia: '3', tempoSessao: '30', modo: 'continuo', limitante: 'Muscular' }, flags: {} },
    { id: 'run-meia', label: 'Meia maratona · prova marcada · 4x', answers: { objetivo: 'meia', experiencia: '1a3', frequencia: '4', tempoSessao: '60', modo: 'prova', limitante: 'LT2' }, flags: {} },
    { id: 'run-5k', label: '5k/10k · contínuo · 5x', answers: { objetivo: '5k10k', experiencia: 'mais3', frequencia: '5', tempoSessao: '45', modo: 'continuo', limitante: 'VO2max' }, flags: {} },
  ],
}

// Notas (pass-rate das validações) por cenário: no ar × trabalho do produto.
const testScores: Record<ProductId, { workId?: string; rows: [number, number?][] }> = {
  'weight-training': { workId: 'w-014', rows: [[1, 1], [0.94, 0.94], [0.89, 0.92], [0.81, 0.94], [0.86, 0.83], [1, 1], [0.78, 0.78]] },
  'strength-runners': { workId: 'w-016', rows: [[0.92, 0.92], [0.88, 0.88], [0.9, 0.9], [0.85, 0.85]] },
  running: { rows: [[0.9], [0.84], [0.81]] },
}

const runFor = (i: number) => ['run-0139', 'run-0137', 'run-0142'][i % 3]

function tests(p: ProductId): TestRow[] {
  const t = testScores[p]
  return scenarios[p].map((scenario, i) => {
    const [m, w] = t.rows[i]
    return {
      scenario,
      main: { runId: runFor(i), status: 'ok' as const, score: m },
      ...(t.workId && w != null ? { work: { runId: 'run-0142', status: 'ok' as const, score: w, workId: t.workId }, verdict: w - m > 0.005 ? ('melhorou' as const) : w - m < -0.005 ? ('piorou' as const) : ('igual' as const) } : {}),
    }
  })
}

const generators: Record<ProductId, Generator[]> = {
  'weight-training': [
    ...(['beginer', 'beginer-lesao', 'intermediate', 'intermediate-lesao', 'advanced', 'advanced-lesao'] as const).map((n, i) => ({
      id: `nxt-lift-${n}-script`,
      kind: 'script' as const,
      label: `Script ${n.replace('beginer', 'iniciante').replace('intermediate', 'intermediário').replace('advanced', 'avançado').replace('-lesao', ' com lesão')}`,
      repo: 'mastra' as const,
      publishedSha: 'b71d0e8',
      publishedAt: daysAgo(4 + i),
      workId: n === 'advanced-lesao' ? 'w-014' : undefined,
      passRate: [0.94, 0.95, 0.96, 0.88, 1, 0.87][i],
    })),
    { id: 'nxt-lift-warmup-script', kind: 'script', label: 'Script de aquecimento', repo: 'mastra', publishedSha: '3a0b7e1', publishedAt: daysAgo(20), passRate: 1 },
    { id: 'nxt-lift-mobility-script', kind: 'script', label: 'Script de mobilidade', repo: 'mastra', publishedSha: '3a0b7e1', publishedAt: daysAgo(20), workId: 'w-012', passRate: 0.93 },
    { id: 'nxt-lift-avancado-lesao', kind: 'skill', label: 'Skill avançado com lesão (regras)', repo: 'agents', publishedSha: '4e1a9c2', publishedAt: daysAgo(12), workId: 'w-014', passRate: 0.87 },
    { id: 'generate-microcycle-weight-training-free', kind: 'workflow', label: 'Workflow da semana', repo: 'mastra', publishedSha: 'b71d0e8', publishedAt: daysAgo(4) },
  ],
  'strength-runners': [
    { id: 'nxt-strength-runners-script', kind: 'script', label: 'Script de força para corredores', repo: 'mastra', publishedSha: '1be77d4', publishedAt: daysAgo(9), passRate: 0.89 },
    { id: 'generate-microcycle-strength-runners-free', kind: 'workflow', label: 'Workflow da semana', repo: 'mastra', publishedSha: '1be77d4', publishedAt: daysAgo(9) },
  ],
  running: [
    { id: 'nxt-run-script', kind: 'script', label: 'Script de corrida', repo: 'mastra', publishedSha: '91d3f0a', publishedAt: daysAgo(6), passRate: 0.81 },
    { id: 'nxt-run', kind: 'skill', label: 'Skill de corrida (regras)', repo: 'agents', publishedSha: '91d3f0a', publishedAt: daysAgo(30), passRate: 0.81 },
    { id: 'generate-microcycle-running-free', kind: 'workflow', label: 'Workflow da semana', repo: 'mastra', publishedSha: '91d3f0a', publishedAt: daysAgo(6) },
  ],
}

const meta: Record<ProductId, Pick<Product, 'name' | 'icon' | 'description' | 'appPaths' | 'generatorSummary' | 'publishedAt' | 'qualityPassRate'>> = {
  'weight-training': { name: 'Musculação', icon: '🏋', description: 'Treino de academia em 6 semanas, por nível e lesão.', appPaths: ['/plan/weight-training', '/plan/weight-training/preferences'], generatorSummary: '6 scripts (nível × lesão) + aquecimento + mobilidade', publishedAt: daysAgo(4), qualityPassRate: 0.93 },
  'strength-runners': { name: 'Força para Corredores', icon: '🦵', description: 'Força e pliometria para quem corre, 2 ou 3 vezes por semana.', appPaths: ['/plan/strength-runners', '/plan/strength-runners/preferences'], generatorSummary: '1 script determinístico (nível muda volume)', publishedAt: daysAgo(9), qualityPassRate: 0.89 },
  running: { name: 'Corrida', icon: '🏃', description: 'Plano de corrida com ou sem prova marcada.', appPaths: ['/plan/running', '/plan/running/preferences'], generatorSummary: '1 script (prova ou contínuo) + calculadora de pace', publishedAt: hoursAgo(26), qualityPassRate: 0.81 },
}

export function product(id: ProductId): Product {
  return {
    id,
    ...meta[id],
    health: questionsHealth(id),
    works: details.filter((w) => w.product === id && w.kind !== 'novo-produto').map((w) => ({ id: w.id, title: w.title, step: w.step, status: w.status })),
    flow: flows[id],
    generators: generators[id],
    scenarios: scenarios[id],
    tests: tests(id),
    ...(testScores[id].workId ? { testsWorkId: testScores[id].workId } : {}),
  }
}

export const productIds: ProductId[] = ['weight-training', 'strength-runners', 'running']
