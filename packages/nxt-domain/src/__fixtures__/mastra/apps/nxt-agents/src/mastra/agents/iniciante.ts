import { buildLiftAgent } from './_factory';

export const inicianteAgent = buildLiftAgent({
  id: 'inicianteAgent',
  skillName: 'nxt-lift-iniciante',
  description: 'Gera o treino da semana de um iniciante.',
  kind: 'generator',
});
