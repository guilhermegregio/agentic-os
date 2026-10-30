import { z } from 'zod';

export const AnamneseSchema = z.object({
  skillLevel: z.enum(['beginner', 'intermediate', 'advanced']),
  injury: z.enum(['none', 'healed', 'active']),
  jointLimitation: z.array(z.enum(['knee', 'shoulder', 'spine'])).default([]),
  sessionTime: z.enum(['30-45', '45-60']),
  weeklyDays: z.number().int().min(2).max(6).optional(),
  availableDays: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).min(2),
});

export type Anamnese = z.infer<typeof AnamneseSchema>;

const LEVEL_MAP = {
  beginner: 'iniciante',
  intermediate: 'intermediario',
  advanced: 'avancado',
} as const;

export function mapAnamnese(anamnese: Anamnese, semana: number) {
  const baseNivel = LEVEL_MAP[anamnese.skillLevel];
  const isInjured = anamnese.injury === 'active';
  const nivel = isInjured ? `${baseNivel}-lesao` : baseNivel;
  return {
    freq: anamnese.availableDays.length,
    tempo: anamnese.sessionTime,
    semana,
    nivel,
    joints: isInjured ? anamnese.jointLimitation : [],
  };
}
