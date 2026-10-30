// Onde cada produto vive nos repos NXT. Caminhos relativos à raiz de cada repo —
// valem para a main e para qualquer worktree. Só o que o código não diz sozinho
// (seção de cada pergunta, tipo boolean, pasta do n8n) é declarado aqui.
import type { ProductId, QuestionKind } from './types.js'

export const PRODUCT_IDS: ProductId[] = ['weight-training', 'strength-runners', 'running']

/** Arquivos do app (`nxt-app-workout`). */
export const APP = {
  anamneseDomain: 'packages/anamnese-core/src/domain/index.ts',
  studentForm: 'packages/anamnese-core/src/ui/StudentAnamneseForm.tsx',
  runningForm: 'packages/anamnese-core/src/ui/RunningAnamneseForm.tsx',
  prefsCore: ['packages/plan-core/src/domain/preferences-catalog.ts', 'packages/plan-core/src/domain/running-preferences-catalog.ts'],
  prefsWhiteLabel: 'apps/white-label/src/plan/domain/preferences-catalog.ts',
  planPage: 'apps/white-label/src/app/(app)/plan/[productSlug]/page.tsx',
  workoutData: 'packages/workouts-core/src/domain/workout-data.ts',
  n8n: 'apps/n8n-workflows/workflows',
}

/** Arquivos do Mastra (`nxtapp-vps`). */
export const MASTRA = {
  agents: 'apps/nxt-agents/src/mastra/agents',
  workflows: 'apps/nxt-agents/src/mastra/workflows',
  generator: 'apps/nxt-agents/src/lib/microcycle-generator.ts',
  wtMapper: 'apps/nxt-agents/src/lib/anamnese-mapper.ts',
  srMapper: 'apps/nxt-agents/src/lib/strength-runners-mapper.ts',
  outputSchema: 'apps/nxt-agents/src/lib/workout-plan-schema.ts',
  packages: 'packages',
  specs: 'specs',
}

/** Arquivos das skills (`nxt-training-agents`). */
export const AGENTS = { skills: 'skills', evaluations: 'evaluations', dist: 'dist' }

export interface ProductSpec {
  id: ProductId
  name: string
  icon: string
  anamnese:
    | {
        form: 'student'
        /** Função do `StudentAnamneseForm` que lista os passos. */
        stepsFn: string
        /** Export do `anamnese-core` com as opções por chave de `answers`. */
        catalog: string
      }
    | {
        form: 'running'
        /** Const dos passos no `RunningAnamneseForm`. */
        stepsConst: string
        /** Id do passo → chave em `answers` (quando difere). */
        stepKey: Record<string, string>
        /** Chave → export do `anamnese-core` com as opções. */
        optionExports: Record<string, string>
        /** Perguntas dentro de outro passo (ex.: data da prova dentro de "modo"). */
        nested: { key: string; title: string; kind: QuestionKind; after: string }[]
      }
  /** Const do catálogo de preferências no white-label. */
  prefsCatalog: string
  /** Função do resumo em `plan/[productSlug]/page.tsx`. */
  summaryFn: string
  mastra: {
    schemaFile: string
    schema: string
    /** `import`: o módulo é importável sozinho; `slice`: o schema é recortado do workflow e avaliado com o zod do repo. */
    schemaMode: 'import' | 'slice'
    /** Função que traduz a anamnese para o gerador; sem ela, os acessos a `inputData.anamnese` no arquivo do schema. */
    mapperFile: string
    mapperFn?: string
  }
  workflowId: string
  /** Pasta do produto em `apps/n8n-workflows/workflows/`. */
  n8nDir: string
}

export const PRODUCTS: Record<ProductId, ProductSpec> = {
  'weight-training': {
    id: 'weight-training',
    name: 'Musculação',
    icon: '🏋',
    anamnese: { form: 'student', stepsFn: 'weightTrainingSteps', catalog: 'weightTrainingCatalogs' },
    prefsCatalog: 'PREFERENCES_CATALOG',
    summaryFn: 'strengthSummary',
    mastra: { schemaFile: MASTRA.wtMapper, schema: 'AnamneseSchema', schemaMode: 'import', mapperFile: MASTRA.wtMapper, mapperFn: 'mapAnamnese' },
    workflowId: 'generate-microcycle-weight-training-free',
    n8nDir: 'weight-training-free',
  },
  'strength-runners': {
    id: 'strength-runners',
    name: 'Força para Corredores',
    icon: '🦵',
    anamnese: { form: 'student', stepsFn: 'strengthRunnersSteps', catalog: 'strengthRunnersCatalogs' },
    prefsCatalog: 'STRENGTH_RUNNERS_PREFERENCES_CATALOG',
    summaryFn: 'strengthSummary',
    mastra: {
      schemaFile: MASTRA.srMapper,
      schema: 'StrengthRunnersAnamneseSchema',
      schemaMode: 'import',
      mapperFile: MASTRA.srMapper,
      mapperFn: 'mapStrengthRunnersAnamnese',
    },
    workflowId: 'generate-microcycle-strength-runners-free',
    n8nDir: 'strength-runners-v2',
  },
  running: {
    id: 'running',
    name: 'Corrida',
    icon: '🏃',
    anamnese: {
      form: 'running',
      stepsConst: 'STEPS',
      stepKey: { tempo: 'tempoSessao' },
      optionExports: {
        objetivo: 'runningObjetivoOptions',
        experiencia: 'runningExperienciaOptions',
        frequencia: 'runningFrequenciaOptions',
        tempoSessao: 'runningTempoOptions',
        modo: 'runningModoOptions',
        limitante: 'runningLimitanteOptions',
        teste: 'RUNNING_TESTS',
      },
      nested: [{ key: 'dataProva', title: 'Data da prova', kind: 'date', after: 'modo' }],
    },
    prefsCatalog: 'RUNNING_PREFERENCES_CATALOG',
    summaryFn: 'runningSummary',
    mastra: {
      schemaFile: `${MASTRA.workflows}/generate-microcycle-running-free.ts`,
      schema: 'RunningAnamneseSchema',
      schemaMode: 'slice',
      mapperFile: `${MASTRA.workflows}/generate-microcycle-running-free.ts`,
    },
    workflowId: 'generate-microcycle-running-free',
    n8nDir: 'running',
  },
}

/** Seção de cada chave de `answers` — a anamnese não agrupa; as preferências só agrupam o que têm. */
export const SECTIONS: Record<string, string> = {
  trainingGoal: 'Objetivos',
  primaryFocus: 'Objetivos',
  motivation: 'Objetivos',
  objetivo: 'Objetivos',
  limitante: 'Objetivos',
  skillLevel: 'Experiência',
  strengthFrequency: 'Experiência',
  pliometryExperience: 'Experiência',
  lpoExperience: 'Experiência',
  experiencia: 'Experiência',
  injury: 'Saúde',
  jointLimitation: 'Saúde',
  weekVolumeRun: 'Corrida',
  intensityRun: 'Corrida',
  posturalControl: 'Corrida',
  jumpResponse: 'Corrida',
  equipment: 'Equipamento',
  weeklyDays: 'Plano',
  availableDays: 'Plano',
  sessionTime: 'Plano',
  startDate: 'Plano',
  planDuration: 'Plano',
  hasCompetition: 'Plano',
  frequencia: 'Plano',
  tempoSessao: 'Plano',
  modo: 'Plano',
  dataProva: 'Plano',
  teste: 'Teste',
}

/** Chaves que o form pergunta como opção mas o `build*Answers` grava como boolean. */
export const KIND_OVERRIDES: Record<string, QuestionKind> = { hasCompetition: 'boolean' }
