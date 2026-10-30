import { buildLiftAgent } from './_factory';

export const mobilityAgent = buildLiftAgent({
  id: 'mobilityAgent',
  skillName: 'nxt-lift-mobility',
  description: 'Mobilidade pós-treino.',
  kind: 'modifier',
});
