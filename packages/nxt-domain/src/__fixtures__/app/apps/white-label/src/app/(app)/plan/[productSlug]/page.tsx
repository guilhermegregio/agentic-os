import { formatPreferenceValue, getPreferenceById } from "~/plan/domain/preferences-catalog";

const RUNNING_LABELS: Record<string, Record<string, string>> = {
  objetivo: {
    "5k10k": "Melhorar 5k/10k",
    zero: "Começar do zero",
  },
};

function runningSummary(
  answers: Record<string, unknown>,
  totalWeeks: number | null,
): { label: string; value: string }[] {
  const pick = (field: string) => {
    const raw = String(answers[field] ?? "");
    return RUNNING_LABELS[field]?.[raw] ?? raw ?? "—";
  };
  const freq = Number(answers.frequencia);
  return [
    { label: "Objetivo", value: pick("objetivo") || "—" },
    { label: "Dias por semana", value: Number.isFinite(freq) && freq > 0 ? `${freq} dias` : "—" },
    { label: "Tempo da periodização", value: totalWeeks ? `${totalWeeks} semanas` : "—" },
  ];
}

function strengthSummary(
  answers: Record<string, unknown>,
  totalWeeks: number | null,
): { label: string; value: string }[] {
  const fmt = (id: string, value: unknown) => {
    const pref = getPreferenceById(id);
    return pref ? formatPreferenceValue(pref, value) : "—";
  };
  return [
    { label: "Nível", value: fmt("skillLevel", answers.skillLevel) },
    { label: "Foco", value: fmt("primaryFocus", answers.primaryFocus) },
    {
      label: "Dias de treino",
      value: formatTrainingDays(answers.weeklyDays, answers.availableDays),
    },
    { label: "Tempo da periodização", value: totalWeeks ? `${totalWeeks} semanas` : "—" },
  ];
}
