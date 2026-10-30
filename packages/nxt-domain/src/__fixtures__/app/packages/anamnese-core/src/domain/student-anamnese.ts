import {
  competitionOptions,
  injuryOptions,
  jointLimitationOptions,
  pliometryOptions,
  primaryFocusRunningOptions,
  primaryFocusStrengthOptions,
  sessionTimeOptions,
  skillOptions,
  strengthRunnersWeeklyDaysOptions,
  trainingGoalRunningOptions,
  trainingGoalStrengthOptions,
  weekDays,
  weeklyDaysOptions,
} from "./anamnese-options";

export const weightTrainingCatalogs = {
  trainingGoal: trainingGoalStrengthOptions,
  primaryFocus: primaryFocusStrengthOptions,
  skillLevel: skillOptions,
  injury: injuryOptions,
  jointLimitation: jointLimitationOptions,
  weeklyDays: weeklyDaysOptions,
  availableDays: weekDays,
  sessionTime: sessionTimeOptions,
};

export const strengthRunnersCatalogs = {
  trainingGoal: trainingGoalRunningOptions,
  primaryFocus: primaryFocusRunningOptions,
  skillLevel: skillOptions,
  pliometryExperience: pliometryOptions,
  injury: injuryOptions,
  jointLimitation: jointLimitationOptions,
  weeklyDays: strengthRunnersWeeklyDaysOptions,
  availableDays: weekDays,
  hasCompetition: competitionOptions,
};
