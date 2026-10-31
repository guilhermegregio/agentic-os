import { minutesAgo } from '~/mock/clock'
import type { SyncReport } from './types'

export const report: SyncReport = {
  root: 'main',
  generatedAt: minutesAgo(6),
  matrix: [
    { product: 'weight-training', anamnese: 'weightTrainingCatalogs', workflow: 'generate-microcycle-weight-training-free', scripts: ['nxt-lift-advanced-lesao-script', 'nxt-lift-advanced-script', 'nxt-lift-beginer-lesao-script', 'nxt-lift-beginer-script', 'nxt-lift-intermediate-lesao-script', 'nxt-lift-intermediate-script', 'nxt-lift-mobility-script', 'nxt-lift-warmup-script'], skills: ['nxt-lift-avancado-lesao', 'nxt-lift-avancado', 'nxt-lift-iniciante-lesao', 'nxt-lift-iniciante', 'nxt-lift-intermediario-lesao', 'nxt-lift-intermediario', 'nxt-lift-mobility', 'nxt-lift-warmup'], agents: ['avancadoLesaoAgent', 'avancadoAgent', 'inicianteLesaoAgent', 'inicianteAgent', 'intermediarioLesaoAgent', 'intermediarioAgent', 'mobilityAgent', 'warmupAgent'] },
    { product: 'strength-runners', anamnese: 'strengthRunnersCatalogs', workflow: 'generate-microcycle-strength-runners-free', scripts: ['nxt-strength-runners-script'], skills: [], agents: [] },
    { product: 'running', anamnese: 'runningObjetivoOptions', workflow: 'generate-microcycle-running-free', scripts: ['nxt-run-script'], skills: ['nxt-run'], agents: [] },
  ],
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
    {
      id: 'rules-parity',
      title: 'Regras: cópias × fonte única (ou script)',
      ok: false,
      summary: '7 de 8 geradores com cópia divergente (721 regras)',
      details: [
        'Musculação — iniciante contra o script (sem fonte única): skill 69 ✓ · 12 ✕ · 0 —; lesão 69 ✓ · 12 ✕ · 0 —; vídeo 65 ✓ · 0 ✕ · 1 —; validador 63 ✓ · 0 ✕ · 3 —; n8n 2 ✓ · 0 ✕ · 64 —',
        'Musculação — iniciante: fora da lista curada (20): Peck Deck (validador:tier-list), Rosca Direta com Halteres (skill:split 2x-v1), Agachamento Goblet (skill:split 2x-v1)…',
        'Musculação — avançado: exercícios na skill e fora do script: Puxada Alta Pronada (carga max), Pull-Over no Cabo (barra reta)…',
      ],
      checkedAt: minutesAgo(6),
    },
    {
      id: 'cycle-weeks',
      title: 'Semanas do ciclo: regra × script × Mastra × n8n',
      ok: false,
      summary:
        'O macrociclo do n8n tem de 8 a 12 semanas, o workflow do Mastra aceita no máximo 6 e, acima do limite, a semana não volta para a S1 (no intermediário, da S6 em diante cai sempre no deload).',
      details: [
        'semanas lado a lado — nível: regra · script (SEMANA_MAX) · Mastra (zod) · n8n (macrociclo) · acima do limite',
        'iniciante: regra 6 · script 6 · Mastra 1–6 · n8n 8–12 · fica sempre na S6 (Deload Ativo, deload) — não volta para a S1',
        'intermediário: regra 5 · script 5 · Mastra 1–6 · n8n 8–12 · fica sempre na S5 (Deload Estruturado, deload) — não volta para a S1',
        'avançado: regra 6 · script 6 · Mastra 1–6 · n8n 8–12 · fica sempre na S6 (Deload, deload) — não volta para a S1',
      ],
      checkedAt: minutesAgo(6),
    },
  ],
}
