import { z } from 'zod';

function asArray(value: unknown): unknown {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

export const StrengthRunnersAnamneseSchema = z.object({
  skillLevel: z.enum(['beginner', 'intermediate', 'advanced', 'elite']),
  trainingGoal: z.enum(['performance', 'endurance']),
  pliometryExperience: z.enum(['expert', 'beginner']).optional(),
  injury: z.enum(['none', 'healed', 'active']).optional(),
  jointLimitation: z.preprocess(asArray, z.array(z.enum(['knee', 'shoulder', 'spine']))).default([]),
  weeklyDays: z.number().int().optional(),
  availableDays: z.preprocess(asArray, z.array(z.enum(['mon', 'wed', 'fri']))).default([]),
  hasCompetition: z.boolean().optional(),
  startDate: z.string().optional(),
  primaryFocus: z.string().optional(),
});

type SR = z.infer<typeof StrengthRunnersAnamneseSchema>;

const LEVEL_MAP: Record<SR['skillLevel'], string> = {
  beginner: 'iniciante',
  intermediate: 'intermediario',
  advanced: 'avancado',
  elite: 'avancado',
};

export function mapStrengthRunnersAnamnese(anamnese: SR) {
  const considerJoints = anamnese.injury === 'active' || anamnese.injury === 'healed';
  return {
    level: LEVEL_MAP[anamnese.skillLevel],
    goal: anamnese.trainingGoal,
    plyo: anamnese.pliometryExperience ?? 'beginner',
    injuries: considerJoints ? anamnese.jointLimitation : [],
    sessions: anamnese.weeklyDays ?? anamnese.availableDays.length,
    days: anamnese.availableDays,
  };
}
