export const runningObjetivoOptions = [
  { id: "5k10k", label: "Melhorar meu tempo de 5k/10k" },
  { id: "zero", label: "Começar do zero" },
];
export const runningModoOptions = [
  { id: "prova", label: "Tenho uma prova marcada" },
  { id: "continuo", label: "Sem data de prova" },
];
export const runningFrequenciaOptions = ["2", "3", "4"];

export const RUNNING_TESTS = {
  mile: { protocol: "mile" as const, name: "Teste de 1 milha" },
  cooper: { protocol: "cooper" as const, name: "Teste de Cooper (12 minutos)" },
};
