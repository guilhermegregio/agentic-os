import { strengthRunnersCatalogs, weightTrainingCatalogs } from "../domain/student-anamnese";

function singleChoiceStep(id: string, title: string, options: unknown[], extra = {}) {
  return {
    id,
    title,
    render: () => <OptionList options={options} />,
    ...extra,
  };
}

function weeklyDaysStep(options: unknown[]): StepDef {
  return {
    id: "weeklyDays",
    title: "Quantos dias por semana?",
    render: () => <OptionList options={options} />,
  };
}

const availableDaysStep: StepDef = {
  id: "availableDays",
  title: "Quais dias você pode treinar?",
  render: (s) => <WeekDaySelector value={s.availableDays} />,
};

const startDateStep: StepDef = {
  id: "startDate",
  title: "Quando você quer começar?",
  render: (s) => <input type="date" value={s.startDate} />,
};

function summaryStep(modality: string): StepDef {
  return { id: "summary", title: "Seu plano está pronto!", render: () => <SummaryView modality={modality} /> };
}

function weightTrainingSteps(modality: string): StepDef[] {
  const c = weightTrainingCatalogs;
  return [
    singleChoiceStep("trainingGoal", "Qual seu objetivo principal?", c.trainingGoal, {
      subtitle: "Vamos calibrar o plano para isso",
    }),
    singleChoiceStep("primaryFocus", "Qual seu foco como atleta?", c.primaryFocus),
    singleChoiceStep("skillLevel", "Qual seu nível de experiência?", c.skillLevel),
    singleChoiceStep("injury", "Tem histórico de lesões?", c.injury),
    {
      id: "jointLimitation",
      title: "Alguma limitação articular?",
      enabled: (s) => s.injury === "active",
      render: (s) => <MultiOptionList options={c.jointLimitation} value={s.jointLimitation} />,
    },
    weeklyDaysStep(c.weeklyDays),
    availableDaysStep,
    singleChoiceStep("sessionTime", "Tempo disponível por sessão?", c.sessionTime),
    startDateStep,
    summaryStep(modality),
  ];
}

function strengthRunnersSteps(): StepDef[] {
  const c = strengthRunnersCatalogs;
  return [
    singleChoiceStep("trainingGoal", "Qual seu objetivo principal?", c.trainingGoal),
    singleChoiceStep("primaryFocus", "Qual seu foco como corredor?", c.primaryFocus),
    singleChoiceStep("skillLevel", "Qual seu nível de experiência?", c.skillLevel),
    singleChoiceStep("pliometryExperience", "Qual sua experiência com pliometria?", c.pliometryExperience),
    singleChoiceStep("injury", "Tem histórico de lesões?", c.injury),
    {
      id: "jointLimitation",
      title: "Alguma limitação articular?",
      enabled: (s) => s.injury === "active" || s.injury === "healed",
      render: (s) => <MultiOptionList options={c.jointLimitation} value={s.jointLimitation} />,
    },
    weeklyDaysStep(c.weeklyDays),
    availableDaysStep,
    {
      id: "hasCompetition",
      title: "Você tem uma prova marcada?",
      render: (s) => (
        <>
          <OptionList options={c.hasCompetition} value={s.hasCompetition} />
          {s.hasCompetition === "yes" && <input type="date" value={s.raceDate} />}
        </>
      ),
    },
    startDateStep,
    summaryStep("strength-runners"),
  ];
}
