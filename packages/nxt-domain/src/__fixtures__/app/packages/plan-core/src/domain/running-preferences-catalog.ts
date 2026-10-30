import type { Option, PreferenceItem } from "./types";

export function buildRunningPreferencesCatalog(opts: {
  objetivoOptions: Option[];
  frequenciaOptions: Option[];
  modoOptions: Option[];
}): PreferenceItem[] {
  return [
    { id: "objetivo", answersKey: "objetivo", section: "objetivos", label: "Objetivo", kind: "single", options: opts.objetivoOptions },
    { id: "frequencia", answersKey: "frequencia", section: "plano", label: "Dias por semana", kind: "single", options: opts.frequenciaOptions },
    { id: "modo", answersKey: "modo", section: "plano", label: "Tem prova?", kind: "single", options: opts.modoOptions },
    { id: "dataProva", answersKey: "dataProva", section: "plano", label: "Data da prova", kind: "date", conditional: { field: "modo", excludeValues: ["continuo"] } },
  ];
}
