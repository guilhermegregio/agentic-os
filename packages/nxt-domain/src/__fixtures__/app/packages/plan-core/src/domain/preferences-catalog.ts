import type { Option, PreferenceItem } from "./types";

export type PreferencesCatalogOptions = {
  skillOptions: Option[];
  injuryOptions: Option[];
  jointLimitationOptions: Option[];
  trainingGoalStrengthOptions: Option[];
  primaryFocusStrengthOptions: Option[];
  weeklyDaysOptions: Option[];
  sessionTimeOptions: Option[];
};

export function buildPreferencesCatalog(
  opts: PreferencesCatalogOptions,
): PreferenceItem[] {
  return [
    { id: "skillLevel", answersKey: "skillLevel", section: "experiencia", label: "Nível", kind: "single", options: opts.skillOptions },
    { id: "injury", answersKey: "injury", section: "saude", label: "Lesões", kind: "single", options: opts.injuryOptions },
    {
      id: "jointLimitation",
      answersKey: "jointLimitation",
      section: "saude",
      label: "Limitações articulares",
      kind: "multi",
      options: opts.jointLimitationOptions,
      conditional: { field: "injury", excludeValues: ["none", "healed"] },
    },
    { id: "trainingGoal", answersKey: "trainingGoal", section: "objetivos", label: "Objetivo", kind: "single", options: opts.trainingGoalStrengthOptions },
    { id: "primaryFocus", answersKey: "primaryFocus", section: "objetivos", label: "Foco", kind: "single", options: opts.primaryFocusStrengthOptions },
    { id: "weeklyDays", answersKey: "weeklyDays", section: "plano", label: "Dias por semana", kind: "single", options: opts.weeklyDaysOptions },
    { id: "availableDays", answersKey: "availableDays", section: "plano", label: "Dias de treino", kind: "week-days", maxFromKey: "weeklyDays" },
    { id: "sessionTime", answersKey: "sessionTime", section: "plano", label: "Tempo por sessão", kind: "single", options: opts.sessionTimeOptions },
    { id: "startDate", answersKey: "startDate", section: "plano", label: "Data de início", kind: "date" },
  ];
}
