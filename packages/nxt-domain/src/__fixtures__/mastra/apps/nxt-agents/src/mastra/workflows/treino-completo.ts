import { createWorkflow, createStep } from '@mastra/core/workflows';

export const toJson = createStep({
  id: 'to-json',
  execute: async ({ inputData }) => ({ ...inputData, json: parse(inputData.markdown) }),
});

export const persist = createStep({
  id: 'persist',
  execute: async ({ inputData }) => inputData,
});

export const treinoCompletoWorkflow = createWorkflow({ id: 'treino-completo' })
  .then(toJson)
  .then(persist)
  .commit();
