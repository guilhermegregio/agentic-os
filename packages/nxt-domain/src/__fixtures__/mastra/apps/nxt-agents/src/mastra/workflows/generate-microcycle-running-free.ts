import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { generate as generateRunning, render as renderRunning } from 'nxt-run-script';
import { pgPool } from '../workspace';

/** Anamnese de corrida (o workflow importa banco: o schema é recortado, não importado). */
export const RunningAnamneseSchema = z.object({
  objetivo: z.enum(['5k10k', 'zero']),
  modo: z.enum(['prova', 'continuo']),
  frequencia: z.number().int().min(2).max(6),
  lesao: z.boolean().default(false),
});

const gerarTreinoScript = createStep({
  id: 'gerar-treino-running-script',
  execute: async ({ inputData }) => {
    const a = inputData.anamnese;
    const microcycle = generateRunning({ objetivo: a.objetivo, modo: a.modo, frequencia: a.frequencia, lesao: a.lesao });
    return { markdown: renderRunning(microcycle), json: microcycle };
  },
});

const persist = createStep({
  id: 'persist',
  execute: async ({ inputData }) => {
    await pgPool.query('insert', [inputData.input.anamnese.frequencia]);
    return inputData;
  },
});

export const generateMicrocycleRunningFreeWorkflow = createWorkflow({
  id: 'generate-microcycle-running-free',
})
  .then(gerarTreinoScript)
  .then(persist)
  .commit();
