// Perguntas da anamnese por produto e onde cada uma precisa estar pareada.
// Opções: extraídas do código real (anamnese-core `*Catalogs` → fixtures/anamnese-catalogs.json).
// Onde aparece: lido à mão de plan-core (preferências), white-label /plan/[slug] (resumo)
// e dos zod do Mastra. O cálculo de ok/diff abaixo é o mesmo que o drift check real fará.
import type { ProductId, Version } from '~/lib/types'
import catalogs from './fixtures/anamnese-catalogs.json'
import type { Question, QuestionOption, QuestionsReport, SurfaceCell } from './types'

type Cat = Record<string, QuestionOption[]>
const cat = catalogs as unknown as Record<ProductId, Cat>
const wt = cat['weight-training']
const sr = cat['strength-runners']
const run = cat.running

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const num = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i))

type Prefs = { options: QuestionOption[] | null; note?: string; ref?: string } | 'same' | 'missing'
type Mastra = string[] | 'free' | 'ignored' | { derived: string }
type Def = {
  key: string
  section: string
  title: string
  kind: Question['kind']
  options?: QuestionOption[]
  resumo?: string
  prefs: Prefs
  mastra: Mastra
  gerador: boolean | string
  geradorDiff?: string
}

const values = (o: QuestionOption[]) => o.map((x) => x.value)
const listDiff = (want: string[], got: string[]) => ({ missing: want.filter((v) => !got.includes(v)), extra: got.filter((v) => !want.includes(v)) })

function build(product: ProductId, defs: Def[], refs: { anamnese: string; prefs: string; mastra: string; resumo: string }): Question[] {
  return defs.map((d) => {
    const options = d.options ?? []
    const want = values(options)
    const hasList = options.length > 0

    // preferências
    let preferencias: SurfaceCell
    let prefsBroken = false
    if (d.prefs === 'missing') {
      preferencias = { state: 'missing', text: 'Não aparece — o aluno não consegue alterar depois', ref: refs.prefs }
    } else {
      const p = d.prefs === 'same' ? { options } : d.prefs
      const got = p.options ? values(p.options) : want
      const { missing, extra } = listDiff(want, got)
      prefsBroken = hasList && (missing.length > 0 || extra.length > 0)
      preferencias = prefsBroken
        ? {
            state: 'diff',
            text: `Opções diferentes${missing.length ? ` · faltam ${missing.join(', ')}` : ''}${extra.length ? ` · sobram ${extra.join(', ')}` : ''}`,
            values: got,
            ref: p.ref ?? refs.prefs,
          }
        : p.note
          ? { state: 'diff', text: p.note, values: got, ref: p.ref ?? refs.prefs }
          : { state: 'ok', text: hasList ? `Mesmas ${got.length} opções` : 'Editável', values: got, ref: refs.prefs }
    }

    // resumo do plano (/plan/<slug>)
    const resumo: SurfaceCell = !d.resumo
      ? { state: 'n/a', text: 'Não aparece no resumo' }
      : prefsBroken
        ? { state: 'diff', text: `“${d.resumo}” mostra o código cru (ex.: ${want[0]})`, ref: refs.resumo }
        : { state: 'ok', text: `Aparece como “${d.resumo}”`, ref: refs.resumo }

    // Mastra (validação das respostas)
    let mastra: SurfaceCell
    if (d.mastra === 'free') mastra = { state: 'free', text: 'Aceita qualquer valor (não valida)', ref: refs.mastra }
    else if (d.mastra === 'ignored') mastra = { state: 'n/a', text: 'Descartado — não chega ao gerador', ref: refs.mastra }
    else if (!Array.isArray(d.mastra)) mastra = { state: 'ok', text: d.mastra.derived, ref: refs.mastra }
    else {
      const { missing, extra } = listDiff(want, d.mastra)
      mastra = missing.length
        ? { state: 'diff', text: `Rejeita ${missing.join(', ')} → geração falha`, values: d.mastra, ref: refs.mastra }
        : { state: 'ok', text: extra.length ? `Valida · aceita também ${extra.join(', ')}` : 'Valida as mesmas opções', values: d.mastra, ref: refs.mastra }
    }

    const gerador: SurfaceCell = d.geradorDiff
      ? { state: 'diff', text: d.geradorDiff }
      : d.gerador === false
        ? { state: 'n/a', text: 'Não muda o treino' }
        : { state: 'ok', text: d.gerador === true ? 'Muda o treino' : d.gerador }

    const anamnese: SurfaceCell = { state: 'ok', text: hasList ? `${options.length} opções` : { date: 'Data', number: 'Número', boolean: 'Sim / Não', single: 'Escolha', multi: 'Várias' }[d.kind], values: want, ref: `${refs.anamnese}.${d.key}` }

    const change = options.some((o) => o.change) ? 'changed' : undefined
    return { key: d.key, section: d.section, title: d.title, kind: d.kind, options, change, surfaces: { anamnese, resumo, preferencias, mastra, gerador } } satisfies Question
  })
}

const yesNo: QuestionOption[] = [
  { value: 'yes', label: 'Sim' },
  { value: 'no', label: 'Não' },
]

function weightTraining(version: Version): Question[] {
  const joints = version === 'w-013' ? [...wt.jointLimitation, { value: 'wrist', label: 'Punho', change: 'added' as const }] : wt.jointLimitation
  return build(
    'weight-training',
    [
      { key: 'trainingGoal', section: 'Objetivos', title: 'Qual seu objetivo principal?', kind: 'single', options: wt.trainingGoal, prefs: 'same', mastra: 'ignored', gerador: false },
      { key: 'primaryFocus', section: 'Objetivos', title: 'Qual seu foco como atleta?', kind: 'single', options: wt.primaryFocus, resumo: 'Foco', prefs: 'same', mastra: 'ignored', gerador: false },
      { key: 'skillLevel', section: 'Experiência', title: 'Qual seu nível de experiência?', kind: 'single', options: wt.skillLevel, resumo: 'Nível', prefs: 'same', mastra: ['beginner', 'intermediate', 'advanced'], gerador: 'Escolhe o gerador (iniciante / intermediário / avançado)' },
      { key: 'strengthFrequency', section: 'Experiência', title: 'Você realiza treino de força atualmente?', kind: 'single', options: wt.strengthFrequency, prefs: 'same', mastra: 'free', gerador: false },
      { key: 'injury', section: 'Saúde', title: 'Tem histórico de lesões?', kind: 'single', options: wt.injury, prefs: 'same', mastra: ['none', 'healed', 'active'], gerador: 'Lesão ativa → gerador “com lesão”' },
      {
        key: 'jointLimitation',
        section: 'Saúde',
        title: 'Alguma limitação articular?',
        kind: 'multi',
        options: joints,
        prefs: { options: joints },
        mastra: ['other', 'spine', 'ankle', 'shoulder', 'hip', 'knee'],
        gerador: 'Troca exercícios que forçam a articulação',
        geradorDiff: version === 'w-013' ? 'Scripts “-lesao” não conhecem punho (wrist)' : undefined,
      },
      { key: 'weeklyDays', section: 'Plano', title: 'Quantos dias por semana?', kind: 'single', options: wt.weeklyDays, resumo: 'Dias de treino', prefs: 'same', mastra: num(2, 6), gerador: 'Define quantas sessões na semana' },
      { key: 'availableDays', section: 'Plano', title: 'Quais dias você pode treinar?', kind: 'multi', options: wt.availableDays, resumo: 'Dias de treino', prefs: 'same', mastra: DAYS, gerador: 'Posiciona as sessões nos dias' },
      { key: 'sessionTime', section: 'Plano', title: 'Tempo disponível por sessão?', kind: 'single', options: wt.sessionTime, resumo: 'Tempo por sessão', prefs: 'same', mastra: ['under-30', '30-45', '45-60', 'over-60'], gerador: 'Limita o volume da sessão' },
      { key: 'startDate', section: 'Plano', title: 'Quando você quer começar?', kind: 'date', prefs: 'same', mastra: { derived: 'Usado pelo n8n (início do macrociclo)' }, gerador: false },
    ],
    {
      anamnese: 'anamnese-core · weightTrainingCatalogs',
      prefs: 'white-label · PREFERENCES_CATALOG (plan-core buildPreferencesCatalog)',
      mastra: 'nxtapp-vps · lib/anamnese-mapper.ts AnamneseSchema',
      resumo: 'white-label · plan/[productSlug]/page.tsx strengthSummary',
    },
  )
}

function strengthRunners(version: Version): Question[] {
  const fixed = version === 'w-016'
  const muscPrefs = (k: 'trainingGoal' | 'primaryFocus'): Prefs =>
    fixed ? 'same' : { options: wt[k], ref: `white-label · STRENGTH_RUNNERS_PREFERENCES_CATALOG usa ${k}StrengthOptions (musculação)` }
  return build(
    'strength-runners',
    [
      { key: 'trainingGoal', section: 'Objetivos', title: 'Qual seu objetivo principal?', kind: 'single', options: sr.trainingGoal, prefs: muscPrefs('trainingGoal'), mastra: ['performance', 'injury-prevention', 'strength-power', 'endurance'], gerador: true },
      { key: 'primaryFocus', section: 'Objetivos', title: 'Qual seu foco como corredor?', kind: 'single', options: sr.primaryFocus, resumo: 'Foco', prefs: muscPrefs('primaryFocus'), mastra: 'free', gerador: false },
      { key: 'motivation', section: 'Objetivos', title: 'O que mais te motiva?', kind: 'single', options: sr.motivation, prefs: 'missing', mastra: 'free', gerador: false },
      { key: 'skillLevel', section: 'Experiência', title: 'Qual seu nível de experiência?', kind: 'single', options: sr.skillLevel, resumo: 'Nível', prefs: 'same', mastra: ['beginner', 'intermediate', 'advanced', 'elite'], gerador: 'Define o nível do motor (elite = avançado)' },
      { key: 'strengthFrequency', section: 'Experiência', title: 'Você realiza treino de força atualmente?', kind: 'single', options: sr.strengthFrequency, prefs: 'same', mastra: 'free', gerador: false },
      { key: 'pliometryExperience', section: 'Experiência', title: 'Qual sua experiência com pliometria?', kind: 'single', options: sr.pliometryExperience, prefs: 'missing', mastra: ['expert', 'intermediate', 'beginner'], gerador: 'Volume e complexidade dos saltos' },
      { key: 'lpoExperience', section: 'Experiência', title: 'Qual sua experiência com levantamento olímpico?', kind: 'single', options: sr.lpoExperience, prefs: 'missing', mastra: ['expert', 'basic', 'none'], gerador: 'Libera ou não arranco/arremesso' },
      { key: 'injury', section: 'Saúde', title: 'Tem histórico de lesões?', kind: 'single', options: sr.injury, prefs: 'same', mastra: ['none', 'healed', 'active'], gerador: true },
      {
        key: 'jointLimitation',
        section: 'Saúde',
        title: 'Alguma limitação articular?',
        kind: 'multi',
        options: sr.jointLimitation,
        prefs: { options: sr.jointLimitation, note: 'Escondida para lesão curada — mas aqui o gerador usa nos dois casos' },
        mastra: ['knee', 'hip', 'shoulder', 'ankle', 'spine', 'other'],
        gerador: 'Filtra exercícios (lesão ativa ou curada)',
      },
      { key: 'weekVolumeRun', section: 'Corrida', title: 'Quanto você corre por semana?', kind: 'single', options: sr.weekVolumeRun, prefs: 'missing', mastra: 'free', gerador: false },
      { key: 'intensityRun', section: 'Corrida', title: 'Qual a intensidade dos seus treinos de corrida?', kind: 'single', options: sr.intensityRun, prefs: 'missing', mastra: 'free', gerador: false },
      { key: 'posturalControl', section: 'Corrida', title: 'Como está seu controle postural na corrida?', kind: 'single', options: sr.posturalControl, prefs: 'missing', mastra: 'free', gerador: false },
      { key: 'jumpResponse', section: 'Corrida', title: 'Como você responde a saltos?', kind: 'single', options: sr.jumpResponse, prefs: 'missing', mastra: 'free', gerador: false },
      { key: 'equipment', section: 'Equipamento', title: 'Quais equipamentos você tem?', kind: 'multi', options: sr.equipment, prefs: 'missing', mastra: 'free', gerador: 'Filtra exercícios pelo equipamento' },
      { key: 'weeklyDays', section: 'Plano', title: 'Quantos dias por semana?', kind: 'single', options: sr.weeklyDays, resumo: 'Dias de treino', prefs: 'same', mastra: 'free', gerador: 'Só prescreve 2 ou 3 dias' },
      { key: 'availableDays', section: 'Plano', title: 'Quais dias você pode treinar?', kind: 'multi', options: sr.availableDays, resumo: 'Dias de treino', prefs: 'same', mastra: DAYS, gerador: true },
      { key: 'sessionTime', section: 'Plano', title: 'Tempo disponível por sessão?', kind: 'single', options: sr.sessionTime, resumo: 'Tempo por sessão', prefs: 'same', mastra: ['under-30', '30-45', '45-60', 'over-60'], gerador: true },
      { key: 'planDuration', section: 'Plano', title: 'Qual a duração do seu ciclo?', kind: 'single', options: sr.planDuration, resumo: 'Tempo da periodização', prefs: 'missing', mastra: { derived: 'Número entre MIN/MAX_CYCLE_WEEKS do script' }, gerador: 'Tamanho do ciclo' },
      { key: 'hasCompetition', section: 'Plano', title: 'Você tem uma prova marcada?', kind: 'boolean', options: yesNo, prefs: 'missing', mastra: { derived: 'Vira true/false (+ raceDate)' }, gerador: 'Periodiza até a prova' },
      { key: 'startDate', section: 'Plano', title: 'Quando você quer começar?', kind: 'date', prefs: 'same', mastra: { derived: 'Vira macrocycle.start_date' }, gerador: false },
    ],
    {
      anamnese: 'anamnese-core · strengthRunnersCatalogs',
      prefs: 'white-label · STRENGTH_RUNNERS_PREFERENCES_CATALOG',
      mastra: 'nxtapp-vps · lib/strength-runners-mapper.ts StrengthRunnersAnamneseSchema',
      resumo: 'white-label · plan/[productSlug]/page.tsx strengthSummary',
    },
  )
}

function running(): Question[] {
  return build(
    'running',
    [
      { key: 'objetivo', section: 'Objetivos', title: 'Qual seu objetivo principal?', kind: 'single', options: run.objetivo, resumo: 'Objetivo', prefs: 'same', mastra: ['5k10k', 'meia', 'maratona', 'peso', 'zero'], gerador: 'Escolhe o tipo de plano' },
      { key: 'limitante', section: 'Objetivos', title: 'O que mais te limita hoje?', kind: 'single', options: run.limitante, resumo: 'Limitante', prefs: 'same', mastra: ['VO2max', 'LT2', 'Economia', 'Muscular'], gerador: 'Ênfase dos treinos de qualidade' },
      { key: 'experiencia', section: 'Experiência', title: 'Há quanto tempo você corre?', kind: 'single', options: run.experiencia, resumo: 'Experiência', prefs: 'same', mastra: { derived: 'Vira nível (iniciante / intermediário / avançado)' }, gerador: true },
      { key: 'frequencia', section: 'Plano', title: 'Quantos dias por semana?', kind: 'single', options: run.frequencia, resumo: 'Dias por semana', prefs: 'same', mastra: num(2, 6), gerador: 'Template do microciclo' },
      { key: 'tempoSessao', section: 'Plano', title: 'Quanto tempo por sessão?', kind: 'single', options: run.tempo, resumo: 'Tempo por sessão', prefs: 'same', mastra: ['30', '45', '60', '75', '90'], gerador: true },
      { key: 'modo', section: 'Plano', title: 'Você tem uma prova marcada?', kind: 'single', options: run.modo, prefs: 'same', mastra: ['prova', 'continuo'], gerador: 'Modo prova (regressivo, com taper)' },
      { key: 'dataProva', section: 'Plano', title: 'Data da prova', kind: 'date', prefs: 'same', mastra: { derived: 'Vira semanasAteProva' }, gerador: true },
      {
        key: 'testProtocol',
        section: 'Teste',
        title: 'Teste de corrida (Cooper ou 1 milha)',
        kind: 'single',
        options: [
          { value: 'cooper', label: 'Cooper (12 min)' },
          { value: 'mile', label: '1 milha' },
        ],
        prefs: 'missing',
        mastra: { derived: 'Calcula as zonas de pace' },
        gerador: 'Zonas de pace',
      },
    ],
    {
      anamnese: 'anamnese-core · running-anamnese.ts',
      prefs: 'white-label · RUNNING_PREFERENCES_CATALOG',
      mastra: 'nxtapp-vps · generate-microcycle-running-free.ts RunningAnamneseSchema',
      resumo: 'white-label · plan/[productSlug]/page.tsx runningSummary',
    },
  )
}

const versions: Record<ProductId, { id: Version; label: string }[]> = {
  'weight-training': [
    { id: 'main', label: 'No ar (main)' },
    { id: 'w-013', label: 'w-013 · nova limitação “punho”' },
  ],
  'strength-runners': [
    { id: 'main', label: 'No ar (main)' },
    { id: 'w-016', label: 'w-016 · corrigir opções das preferências' },
  ],
  running: [{ id: 'main', label: 'No ar (main)' }],
}

export function questionsReport(product: ProductId, version: Version): QuestionsReport {
  const questions = product === 'weight-training' ? weightTraining(version) : product === 'strength-runners' ? strengthRunners(version) : running()
  return { product, version, questions, versions: versions[product] }
}

/** Contagem usada nos cards do Início. */
export function questionsHealth(product: ProductId) {
  const qs = questionsReport(product, 'main').questions
  const cells = qs.flatMap((q) => Object.values(q.surfaces))
  return {
    questions: qs.length,
    broken: qs.filter((q) => Object.values(q.surfaces).some((c) => c.state === 'diff')).length,
    notEditable: qs.filter((q) => q.surfaces.preferencias.state === 'missing').length,
    cells: cells.length,
  }
}
