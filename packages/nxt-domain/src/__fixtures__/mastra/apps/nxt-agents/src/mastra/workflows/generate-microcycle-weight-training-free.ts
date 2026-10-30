import { createStep, createWorkflow } from '@mastra/core/workflows';
import { AnamneseSchema, mapAnamnese } from '../../lib/anamnese-mapper';
import { scriptPort } from '../../lib/microcycle-generator';
import { persist, toJson } from './treino-completo';

const parseAnamnese = createStep({
  id: 'parse-anamnese',
  execute: async ({ inputData }) => mapAnamnese(AnamneseSchema.parse(inputData.anamnese), inputData.semana),
});

const gerarTreinoScript = createStep({
  id: 'gerar-treino-script',
  execute: async ({ inputData }) => ({ ...inputData, markdown: scriptPort.generateBase(inputData) }),
});

const aplicarWarmupScript = createStep({
  id: 'aplicar-warmup-script',
  execute: async ({ inputData }) => {
    if (!inputData.input.includeWarmup) return inputData;
    return { ...inputData, markdown: scriptPort.applyWarmup(inputData.markdown) };
  },
});

const aplicarMobilityScript = createStep({
  id: 'aplicar-mobility-script',
  execute: async ({ inputData }) => {
    if (!inputData.input.includeMobility) return inputData;
    return { ...inputData, markdown: scriptPort.applyMobility(inputData.markdown, 10) };
  },
});

export const generateMicrocycleWeightTrainingFreeWorkflow = createWorkflow({
  id: 'generate-microcycle-weight-training-free',
})
  .then(parseAnamnese)
  .then(gerarTreinoScript)
  .then(aplicarWarmupScript)
  .then(aplicarMobilityScript)
  .then(toJson)
  .then(persist)
  .commit();
