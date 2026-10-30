import { minutesAgo } from '~/mock/clock'
import type { SyncReport } from './types'

export const report: SyncReport = {
  generatedAt: minutesAgo(6),
  checks: [
    {
      id: 'preferences-vocab',
      product: 'strength-runners',
      title: 'Preferências do plano usam as mesmas opções da anamnese',
      ok: false,
      summary: 'Força p/ Corredores: Objetivo e Foco usam as listas de musculação',
      details: [
        'white-label plan/domain/preferences-catalog.ts: STRENGTH_RUNNERS_PREFERENCES_CATALOG usa trainingGoalStrengthOptions e primaryFocusStrengthOptions',
        'anamnese envia performance|injury-prevention|strength-power|endurance e athlete|fit|hybrid → preferências e resumo mostram o código cru',
        '10 perguntas só deste produto não aparecem nas preferências (pliometria, LPO, equipamento, corrida…)',
      ],
      checkedAt: minutesAgo(6),
      openWorkId: 'w-016',
    },
    {
      id: 'anamnese-vocab',
      product: 'weight-training',
      title: 'Anamnese do app × validação do Mastra',
      ok: true,
      summary: 'No ar: tudo bate. No w-013, “wrist” ainda não é aceito pelo Mastra',
      details: ['main: AnamneseSchema aceita todas as opções de weightTrainingCatalogs', 'w-013: jointLimitation "wrist" ausente em AnamneseSchema (lib/anamnese-mapper.ts)'],
      checkedAt: minutesAgo(6),
      openWorkId: 'w-013',
    },
    {
      id: 'skill-bundle',
      title: 'Skill empacotada (dist/*.skill) = cópia no nxtapp-vps',
      ok: false,
      summary: 'nxt-lift-iniciante.skill diverge (sha 3c91… ≠ 8a0f…)',
      details: ['nxt-training-agents/dist/nxt-lift-iniciante.skill sha256 3c91e0…', 'nxtapp-vps/specs/nxt-lift-iniciante.skill sha256 8a0f42…', 'demais 8 skills batem'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'skill-vs-script',
      product: 'weight-training',
      title: 'Skill × script dão o mesmo resultado nos evals',
      ok: false,
      summary: 'Intermediário com lesão: 2/24 casos divergem',
      details: ['joelho-active-w3: skill remove Agachamento Búlgaro, script mantém', 'joelho-healed-w5: script troca Leg Press por Cadeira Extensora, skill não'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'output-schema',
      title: 'Formato de saída × cards do app',
      ok: true,
      summary: 'WorkoutPlanSchema compatível com ParsedWorkout',
      details: ['aviso: exercises[].instructions não vira ParsedExercise.notes — as instruções não aparecem nos cards'],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'verify-paths',
      product: 'weight-training',
      title: 'Verificação automática dos scripts roda',
      ok: false,
      summary: '6 scripts apontam para um grade_runs.py que não existe',
      details: ['packages/nxt-lift-*-script/verify.ts → ../../nxt-lift-iniciante/scripts/grade_runs.py'],
      checkedAt: minutesAgo(6),
      openWorkId: 'w-011',
    },
  ],
}
