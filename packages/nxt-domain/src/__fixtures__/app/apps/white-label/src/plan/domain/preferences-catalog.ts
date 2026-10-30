import {
  injuryOptions,
  jointLimitationOptions,
  primaryFocusStrengthOptions,
  runningFrequenciaOptions,
  runningModoOptions,
  runningObjetivoOptions,
  sessionTimeOptions,
  skillOptions,
  strengthRunnersWeeklyDaysOptions,
  trainingGoalStrengthOptions,
  weeklyDaysOptions,
} from "@nxt/anamnese-core";
import { buildPreferencesCatalog, buildRunningPreferencesCatalog, type Option, type PreferenceItem } from "@nxt/plan-core";

export const PREFERENCES_CATALOG: PreferenceItem[] = buildPreferencesCatalog({
  skillOptions,
  injuryOptions,
  jointLimitationOptions,
  trainingGoalStrengthOptions,
  primaryFocusStrengthOptions,
  weeklyDaysOptions,
  sessionTimeOptions,
});

// Mesmos campos, dias limitados a 2 ou 3 — e as listas de musculação (o drift plantado).
export const STRENGTH_RUNNERS_PREFERENCES_CATALOG: PreferenceItem[] =
  buildPreferencesCatalog({
    skillOptions,
    injuryOptions,
    jointLimitationOptions,
    trainingGoalStrengthOptions,
    primaryFocusStrengthOptions,
    weeklyDaysOptions: strengthRunnersWeeklyDaysOptions,
    sessionTimeOptions,
  });

function numericOptions(ids: string[], suffix: string): Option[] {
  return ids.map((id) => ({ id, label: `${id} ${suffix}` }));
}

export const RUNNING_PREFERENCES_CATALOG: PreferenceItem[] =
  buildRunningPreferencesCatalog({
    objetivoOptions: runningObjetivoOptions,
    frequenciaOptions: numericOptions(runningFrequenciaOptions, "dias"),
    modoOptions: runningModoOptions,
  });

export function catalogForModality(anamneseModality: string | null | undefined): PreferenceItem[] {
  return anamneseModality === "running"
    ? RUNNING_PREFERENCES_CATALOG
    : anamneseModality === "strength-runners"
      ? STRENGTH_RUNNERS_PREFERENCES_CATALOG
      : PREFERENCES_CATALOG;
}
