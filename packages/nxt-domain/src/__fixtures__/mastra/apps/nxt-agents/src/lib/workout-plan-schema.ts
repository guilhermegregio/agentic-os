import { z } from 'zod';

export const ExerciseSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  sets: z.string(),
  pse: z.string(),
  instructions: z.string(),
});

export const WorkoutSchema = z.object({
  name: z.string().min(1),
  sessionDay: z.number().int().min(1).max(7),
  exercises: z.array(ExerciseSchema).min(1),
});
