export type ParsedExercise = {
  id?: string;
  name: string;
  sets?: number | string;
  pse?: number;
  notes?: string;
};

export type ParsedWorkout = {
  sessionDay?: number;
  name?: string;
  exercises: ParsedExercise[];
};
