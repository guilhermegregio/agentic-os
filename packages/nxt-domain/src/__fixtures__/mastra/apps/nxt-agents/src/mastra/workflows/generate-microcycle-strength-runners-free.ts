import { createStep, createWorkflow } from '@mastra/core/workflows';
import { mapStrengthRunnersAnamnese, StrengthRunnersAnamneseSchema } from '../../lib/strength-runners-mapper';

const parseAnamnese = createStep({
  id: 'parse-anamnese',
  execute: async ({ inputData }) => mapStrengthRunnersAnamnese(StrengthRunnersAnamneseSchema.parse(inputData.anamnese)),
});

const gerarTreino = createStep({ id: 'gerar-treino', execute: async ({ inputData }) => inputData });
const toJson = createStep({ id: 'to-json', execute: async ({ inputData }) => inputData });
const persist = createStep({ id: 'persist', execute: async ({ inputData }) => inputData });

export const generateMicrocycleStrengthRunnersFreeWorkflow = createWorkflow({
  id: 'generate-microcycle-strength-runners-free',
})
  .then(parseAnamnese)
  .then(gerarTreino)
  .then(toJson)
  .then(persist)
  .commit();
