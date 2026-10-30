export type Option = { id: string; label: string; description?: string };

export const skillOptions: Option[] = [
  { id: "beginner", label: "Iniciante" },
  { id: "intermediate", label: "Intermediário" },
  { id: "advanced", label: "Avançado" },
];
export const injuryOptions: Option[] = [
  { id: "active", label: "Sim, com dor atual" },
  { id: "healed", label: "Sim, mas sem dor" },
  { id: "none", label: "Não tenho histórico" },
];
export const jointLimitationOptions: Option[] = [
  { id: "knee", label: "Joelho" },
  { id: "shoulder", label: "Ombro" },
  { id: "spine", label: "Coluna" },
];
export const pliometryOptions: Option[] = [
  { id: "expert", label: "Domínio" },
  { id: "beginner", label: "Sem experiência" },
];
export const weeklyDaysOptions: Option[] = [
  { id: "2", label: "2 dias" },
  { id: "3", label: "3 dias" },
  { id: "4", label: "4 dias" },
];
export const strengthRunnersWeeklyDaysOptions: Option[] = weeklyDaysOptions.filter((o) => o.id !== "4");
export const sessionTimeOptions: Option[] = [
  { id: "30-45", label: "30 a 45 min" },
  { id: "45-60", label: "45 a 60 min" },
];
export const weekDays: Option[] = [
  { id: "mon", label: "Segunda" },
  { id: "wed", label: "Quarta" },
  { id: "fri", label: "Sexta" },
];
export const competitionOptions: Option[] = [
  { id: "yes", label: "Sim" },
  { id: "no", label: "Não" },
];
export const trainingGoalRunningOptions: Option[] = [
  { id: "performance", label: "Desempenho" },
  { id: "endurance", label: "Resistência" },
];
export const trainingGoalStrengthOptions: Option[] = [
  { id: "hypertrophy", label: "Hipertrofia" },
  { id: "max-strength", label: "Força máxima" },
];
export const primaryFocusRunningOptions: Option[] = [
  { id: "athlete", label: "Athlete Runner" },
  { id: "hybrid", label: "Hybrid Runner" },
];
export const primaryFocusStrengthOptions: Option[] = [
  { id: "bodybuilding", label: "Bodybuilding" },
  { id: "hybrid", label: "Híbrido" },
];
