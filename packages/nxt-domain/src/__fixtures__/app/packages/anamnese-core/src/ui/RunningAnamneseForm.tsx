import { runningFrequenciaOptions, runningModoOptions, runningObjetivoOptions } from "../domain/running-anamnese";

const STEPS: AnamneseStep<RunningAnamneseState>[] = [
  {
    id: "objetivo",
    title: "Qual seu objetivo principal?",
    render: (s) => <OptionList options={runningObjetivoOptions} value={s.objetivo} />,
  },
  {
    id: "frequencia",
    title: "Quantos dias por semana?",
    render: (s) => <Chips options={runningFrequenciaOptions} value={s.frequencia} />,
  },
  {
    id: "modo",
    title: "Você tem uma prova marcada?",
    render: (s) => (
      <>
        <OptionList options={runningModoOptions} value={s.modo} />
        {s.modo === "prova" && <input type="date" value={s.dataProva ?? ""} />}
      </>
    ),
  },
  {
    id: "teste",
    title: "Seu teste de referência",
    render: () => <TestStep />,
  },
];
