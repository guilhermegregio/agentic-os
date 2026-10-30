import { minutesAgo } from '~/mock/clock'
import type { MatrixCell, ModalityRow, SyncReport } from './types'

const ok = (ref: string, note?: string): MatrixCell => ({ state: 'ok', ref, note })
const drift = (ref: string, note: string): MatrixCell => ({ state: 'drift', ref, note })
const miss = (note?: string): MatrixCell => ({ state: 'missing', note })
const na: MatrixCell = { state: 'n/a' }
const anam = (ref: string) => ok(`anamnese-core/${ref}`)

const matrix: ModalityRow[] = [
  {
    id: 'lift-beginner',
    label: 'Musculação · iniciante',
    cells: {
      skill: drift('nxt-lift-iniciante', 'dist/*.skill ≠ nxtapp-vps/specs/*.skill'),
      script: ok('nxt-lift-beginer-script'),
      agent: ok('iniciante.ts'),
      workflow: ok('generate-microcycle-weight-training-free'),
      anamnese: anam('student-anamnese.ts'),
    },
  },
  {
    id: 'lift-beginner-injury',
    label: 'Musculação · iniciante lesão',
    cells: {
      skill: ok('nxt-lift-iniciante-lesao'),
      script: ok('nxt-lift-beginer-lesao-script'),
      agent: ok('iniciante-lesao.ts'),
      workflow: ok('treino-from-anamnese'),
      anamnese: anam('student-anamnese.ts'),
    },
  },
  {
    id: 'lift-intermediate',
    label: 'Musculação · intermediário',
    cells: {
      skill: ok('nxt-lift-intermediario'),
      script: ok('nxt-lift-intermediate-script'),
      agent: ok('intermediario.ts'),
      workflow: ok('generate-microcycle-weight-training-free'),
      anamnese: anam('student-anamnese.ts'),
    },
  },
  {
    id: 'lift-intermediate-injury',
    label: 'Musculação · intermediário lesão',
    cells: {
      skill: ok('nxt-lift-intermediario-lesao'),
      script: drift('nxt-lift-intermediate-lesao-script', 'regra de joelho divergente da skill (2 casos)'),
      agent: ok('intermediario-lesao.ts'),
      workflow: ok('treino-from-anamnese'),
      anamnese: anam('student-anamnese.ts'),
    },
  },
  {
    id: 'lift-advanced',
    label: 'Musculação · avançado',
    cells: {
      skill: ok('nxt-lift-avancado'),
      script: ok('nxt-lift-advanced-script'),
      agent: ok('avancado.ts'),
      workflow: ok('generate-microcycle-weight-training-free'),
      anamnese: anam('student-anamnese.ts'),
    },
  },
  {
    id: 'lift-advanced-injury',
    label: 'Musculação · avançado lesão',
    cells: {
      skill: ok('nxt-lift-avancado-lesao'),
      script: ok('nxt-lift-advanced-lesao-script'),
      agent: ok('avancado-lesao.ts'),
      workflow: ok('treino-from-anamnese'),
      anamnese: drift('student-anamnese.ts', 'jointLimitation “wrist” no app, ausente no zod'),
    },
  },
  {
    id: 'warmup',
    label: 'Add-on · warmup',
    cells: { skill: ok('nxt-lift-warmup'), script: ok('nxt-lift-warmup-script'), agent: ok('warmup.ts'), workflow: ok('treino-completo'), anamnese: na },
  },
  {
    id: 'mobility',
    label: 'Add-on · mobility',
    cells: {
      skill: ok('nxt-lift-mobility'),
      script: ok('nxt-lift-mobility-script', 'em validação (w-012)'),
      agent: ok('mobility.ts'),
      workflow: ok('treino-completo'),
      anamnese: ok('anamnese-options.ts', 'mobilityMinutes 5|10|15'),
    },
  },
  {
    id: 'running',
    label: 'Corrida',
    cells: {
      skill: ok('nxt-run'),
      script: ok('nxt-run-script'),
      agent: miss('sem agent dedicado (workflow chama o script)'),
      workflow: ok('generate-microcycle-running-free'),
      anamnese: drift('running-anamnese.ts', 'RunningAnamneseSchema sem “targetRace10k”'),
    },
  },
  {
    id: 'strength-runners',
    label: 'Strength runners',
    cells: {
      skill: miss(),
      script: ok('nxt-strength-runners-script'),
      agent: miss(),
      workflow: ok('generate-microcycle-strength-runners-free'),
      anamnese: anam('running-anamnese.ts'),
    },
  },
  {
    id: 'hyrox',
    label: 'HYROX',
    cells: { skill: ok('nxt-hyrox-workout-format', 'só formata — sem gerador'), script: na, agent: na, workflow: na, anamnese: na },
  },
]

export const report: SyncReport = {
  generatedAt: minutesAgo(6),
  matrix,
  checks: [
    {
      id: 'anamnese-vocab',
      title: 'Vocabulário da anamnese (app ↔ zod do Mastra)',
      ok: false,
      summary: '2 valores no app sem par no zod',
      details: [
        'jointLimitation: "wrist" em anamnese-core/src/domain/anamnese-options.ts — ausente em AnamneseSchema (apps/nxt-agents/src/lib/anamnese-mapper.ts)',
        'running.targetRace: "10k" em running-anamnese.ts — ausente em RunningAnamneseSchema',
      ],
      checkedAt: minutesAgo(6),
      openWorkId: 'w-013',
    },
    {
      id: 'skill-bundle',
      title: 'Bundle da skill (dist/*.skill ↔ nxtapp-vps/specs/*.skill)',
      ok: false,
      summary: 'nxt-lift-iniciante.skill diverge (sha 3c91… ≠ 8a0f…)',
      details: ['nxt-training-agents/dist/nxt-lift-iniciante.skill sha256 3c91e0…', 'nxtapp-vps/specs/nxt-lift-iniciante.skill sha256 8a0f42…', 'demais 8 skills batem'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'skill-vs-script',
      title: 'Skill × script determinístico (paridade nos evals)',
      ok: false,
      summary: 'intermediário-lesão: 2/24 casos divergem',
      details: ['caso joelho-active-w3: skill remove Agachamento Búlgaro, script mantém', 'caso joelho-healed-w5: script troca Leg Press por Cadeira Extensora, skill não'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'output-schema',
      title: 'Formato de saída (workout-plan-schema ↔ ParsedWorkout dos cards)',
      ok: true,
      summary: 'WorkoutPlanSchema compatível com ParsedWorkout (workouts-core/src/domain/workout-data.ts)',
      details: ['exercises[].instructions não mapeia para ParsedExercise.notes (aviso, não falha)'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'verify-paths',
      title: 'Caminhos do verify.ts dos scripts',
      ok: false,
      summary: '6 scripts apontam para ../../nxt-lift-iniciante/scripts/grade_runs.py (não existe)',
      details: ['packages/nxt-lift-*-script/verify.ts → layout antigo do repo de skills'],
      checkedAt: minutesAgo(6),
      openWorkId: 'w-011',
    },
  ],
}
