// Protótipo do plano agentic-nxt-fluxo-do-trabalho (só no mock): os três momentos do
// trabalho no fluxo novo — investigando (só leitura), plano esperando você e
// alterando/testando. O shape é o do `WorkDetail` + o `flow` opcional.
import { minutesAgo } from '~/mock/clock'
import type { WorkDetail } from './types'

const wt = (dir: string, branch: string) => `~/code/worktrees/${dir}-${branch.replaceAll('/', '-')}`

const base = { runs: [], impact: [] } satisfies Partial<WorkDetail>

/** (a) Investigando: lê as mains e responde no chat. Sem plano, sem worktree. */
const investigating: WorkDetail = {
  ...base,
  id: 'w-030',
  title: 'Iniciante: treino de 30 min passando do tempo',
  product: 'weight-training',
  step: 1,
  ask: 'Quem escolhe 30 minutos no iniciante está recebendo treino de quase 45. Descobrir por que e corrigir.',
  kind: 'atualizar-agent',
  repos: [],
  status: 'working',
  branch: 'nxtag/w-030-iniciante-30min',
  plan: { id: 'nxtag-w-030-iniciante-30min', vault: 'nxt', tasksDone: 0, tasksTotal: 0 },
  updatedAt: minutesAgo(1),
  lastMessage: 'Lendo como o iniciante calcula o tempo de cada exercício…',
  worktrees: [],
  tasks: [],
  ready: [],
  session: {
    id: 'sess_w030',
    model: 'claude-opus-5-5',
    permissionMode: 'auto',
    state: 'streaming',
    messages: [
      { id: 'a1', role: 'user', at: minutesAgo(9), text: 'Quem escolhe 30 minutos no iniciante está recebendo treino de quase 45. Descobrir por que e corrigir.' },
      { id: 'a2', role: 'operator', at: minutesAgo(9), text: 'Vou primeiro entender o problema lendo o que está no ar. Nesta etapa eu só leio — não altero nada. Quando entender, mando um plano para você aprovar.' },
      { id: 'a3', role: 'tool', tool: 'Read', at: minutesAgo(8), text: '~/code/nxt-training-agents/skills/nxt-lift-iniciante/SKILL.md' },
      { id: 'a4', role: 'tool', tool: 'Read', at: minutesAgo(8), text: '~/code/nxt-training-agents/skills/nxt-lift-iniciante/references/tempo-por-serie.md' },
      { id: 'a5', role: 'tool', tool: 'Read', at: minutesAgo(7), text: '~/code/nxtapp-vps/packages/nxt-lift-beginner-script/src/duration.ts' },
      {
        id: 'a6',
        role: 'tool',
        at: minutesAgo(5),
        text: 'Listar os geradores que montam treino com duração escolhida',
        delegation: {
          model: 'haiku',
          task: 'listar os geradores que montam treino com duração escolhida',
          state: 'done',
          seconds: 38,
          result: '6 geradores usam a duração: iniciante, intermediário, avançado e os 3 “com lesão”. Só o iniciante soma o descanso entre séries duas vezes (duration.ts, linha 41).',
        },
      },
      { id: 'a7', role: 'operator', at: minutesAgo(4), text: 'Achei uma pista: no iniciante o descanso entre séries entra duas vezes na conta do tempo. Isso explica uns 12 minutos a mais. Vou confirmar com 2 cenários antes de mandar o plano.' },
      {
        id: 'a8',
        role: 'tool',
        at: minutesAgo(1),
        text: 'Gerar 2 cenários de 30 min no que está no ar e medir o tempo total',
        delegation: { model: 'haiku', task: 'gerar 2 cenários de 30 min no que está no ar e medir o tempo total', state: 'running' },
      },
    ],
  },
  flow: {
    phase: 'investigando',
    reads: [
      { repo: 'agents', files: 9 },
      { repo: 'mastra', files: 4 },
    ],
  },
}

/** (b) Plano enviado: o assistente parou e espera você aprovar ou pedir ajuste. */
const planWaiting: WorkDetail = {
  ...base,
  id: 'w-031',
  title: 'Dor no punho: tirar a barra com pegada pronada',
  product: 'weight-training',
  step: 2,
  ask: 'Na musculação, quem marca dor no punho não deveria receber exercícios com barra e pegada pronada (rosca inversa, remada pronada).',
  kind: 'atualizar-agent',
  repos: ['agents', 'mastra'],
  status: 'waiting-human',
  branch: 'nxtag/w-031-punho-pronada',
  plan: { id: 'nxtag-w-031-punho-pronada', vault: 'nxt', tasksDone: 0, tasksTotal: 0 },
  updatedAt: minutesAgo(3),
  lastMessage: 'Mandei o plano (no topo da tela). Fico parado até você aprovar ou pedir ajuste.',
  worktrees: [],
  tasks: [],
  ready: [],
  session: {
    id: 'sess_w031',
    model: 'claude-opus-5-5',
    permissionMode: 'auto',
    state: 'waiting',
    messages: [
      { id: 'b1', role: 'user', at: minutesAgo(22), text: 'Na musculação, quem marca dor no punho não deveria receber exercícios com barra e pegada pronada (rosca inversa, remada pronada).' },
      { id: 'b2', role: 'operator', at: minutesAgo(22), text: 'Vou ler o que está no ar para ver onde a dor no punho é tratada. Só leitura por enquanto.' },
      { id: 'b3', role: 'tool', tool: 'Read', at: minutesAgo(20), text: '~/code/nxt-training-agents/skills/nxt-lift-avancado-lesao/references/limitacoes-articulares.md' },
      { id: 'b4', role: 'tool', tool: 'Read', at: minutesAgo(19), text: '~/code/nxtapp-vps/packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts' },
      {
        id: 'b5',
        role: 'tool',
        at: minutesAgo(15),
        text: 'Procurar exercícios com pegada pronada nos 6 geradores',
        delegation: {
          model: 'haiku',
          task: 'procurar exercícios com pegada pronada nos 6 geradores',
          state: 'done',
          seconds: 52,
          result: 'Aparecem em 3 dos 6: avançado com lesão (rosca inversa, remada pronada), intermediário com lesão (remada pronada) e iniciante com lesão (nenhum hoje, mas o catálogo permite). Os outros 3 não tratam punho.',
        },
      },
      {
        id: 'b6',
        role: 'operator',
        at: minutesAgo(3),
        text: 'Mandei o plano (no topo da tela): os 3 geradores “com lesão” passam a trocar a barra pronada por halteres em pegada neutra quando o punho dói. Fico parado até você aprovar ou pedir ajuste — não altero nada antes.',
      },
    ],
  },
  flow: {
    phase: 'plano',
    reads: [
      { repo: 'agents', files: 11 },
      { repo: 'mastra', files: 6 },
    ],
    plan: {
      status: 'proposed',
      sentAt: minutesAgo(3),
      revisions: [],
      forStudent: [
        'Quem marca dor no punho deixa de receber rosca inversa e remada com barra pronada.',
        'No lugar, recebe a mesma puxada com halteres em pegada neutra (palmas viradas uma para a outra).',
        'Quem não marca dor no punho continua recebendo o treino de hoje, sem mudança.',
      ],
      why: 'A pegada pronada com barra força o punho dobrado para trás. Hoje só o aquecimento respeita a dor no punho; a escolha dos exercícios principais não olha para ela.',
      repos: [
        { repo: 'agents', why: 'as regras das skills “com lesão” (o texto que explica a troca)' },
        { repo: 'mastra', why: 'os scripts “com lesão” que de fato escolhem os exercícios' },
      ],
      files: [
        { repo: 'agents', path: 'skills/nxt-lift-avancado-lesao/references/limitacoes-articulares.md', what: 'regra do punho para pegada pronada' },
        { repo: 'agents', path: 'skills/nxt-lift-intermediario-lesao/references/limitacoes-articulares.md', what: 'mesma regra' },
        { repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts', what: 'filtro: punho ativo tira barra pronada' },
        { repo: 'mastra', path: 'packages/nxt-lift-intermediate-lesao-script/src/injury-filter.ts', what: 'mesmo filtro' },
        { repo: 'mastra', path: 'packages/nxt-lift-beginner-lesao-script/src/injury-filter.ts', what: 'mesmo filtro (preventivo)' },
      ],
      howToTest: [
        'Gerar os 7 cenários de musculação no que está no ar e neste trabalho (tela Testar).',
        'Conferir que nos 2 cenários com dor no punho não aparece barra pronada.',
        'Conferir que os 5 cenários sem dor no punho ficam iguais ao que está no ar.',
        '`pnpm verify` dos 3 scripts “com lesão” verde.',
      ],
    },
  },
}

/** (c) Alterando/testando: plano aprovado, worktrees criados, arquivos alterados. */
const changing: WorkDetail = {
  ...base,
  id: 'w-032',
  title: 'Avançado: semana de deload com metade das séries',
  product: 'weight-training',
  step: 3,
  ask: 'Na semana 6 do avançado (deload) o volume tem que cair pela metade. Hoje só a carga cai; as séries continuam iguais.',
  kind: 'atualizar-agent',
  repos: ['agents', 'mastra'],
  status: 'waiting-human',
  branch: 'nxtag/w-032-deload-avancado',
  plan: { id: 'nxtag-w-032-deload-avancado', vault: 'nxt', tasksDone: 0, tasksTotal: 0 },
  updatedAt: minutesAgo(6),
  lastMessage: 'Alterei os 3 scripts avançados e o verify passou. Falta você testar com este trabalho.',
  impact: [
    { place: 'skill', label: 'Skill avançado — regra do deload', state: 'done' },
    { place: 'script', label: 'Scripts avançados — séries da semana 6', state: 'done' },
    { place: 'cards', label: 'Formato de saída (sem mudança)', state: 'n/a' },
  ],
  tests: { scenarios: 7, better: 2, worse: 0, same: 5 },
  worktrees: [
    {
      repo: 'agents',
      path: wt('nxt-training-agents', 'nxtag/w-032-deload-avancado'),
      branch: 'nxtag/w-032-deload-avancado',
      base: 'main@4e1a9c2',
      ahead: 1,
      behind: 0,
      dirty: 0,
      diff: {
        files: 1,
        insertions: 14,
        deletions: 3,
        top: [{ path: 'skills/nxt-lift-avancado/references/periodizacao.md', insertions: 14, deletions: 3, status: 'M', summary: 'semana 6: “metade das séries, carga −20%” no lugar de “só carga −20%”' }],
      },
    },
    {
      repo: 'mastra',
      path: wt('nxtapp-vps', 'nxtag/w-032-deload-avancado'),
      branch: 'nxtag/w-032-deload-avancado',
      base: 'main@b71d0e8',
      ahead: 2,
      behind: 0,
      dirty: 0,
      diff: {
        files: 4,
        insertions: 41,
        deletions: 9,
        top: [
          { path: 'packages/nxt-lift-advanced-script/src/periodization.ts', insertions: 9, deletions: 3, status: 'M', summary: 'semana 6 divide as séries por 2 (arredonda para cima)' },
          { path: 'packages/nxt-lift-advanced-wm-script/src/periodization.ts', insertions: 9, deletions: 3, status: 'M', summary: 'mesma regra (avançado mulheres)' },
          { path: 'packages/nxt-lift-advanced-lesao-script/src/periodization.ts', insertions: 9, deletions: 3, status: 'M', summary: 'mesma regra (avançado com lesão)' },
          { path: 'packages/nxt-lift-advanced-script/test/deload.test.ts', insertions: 14, deletions: 0, status: 'A', summary: 'teste novo: semana 6 com metade das séries' },
        ],
      },
    },
  ],
  tasks: [],
  session: {
    id: 'sess_w032',
    model: 'claude-opus-5-5',
    permissionMode: 'auto',
    state: 'waiting',
    messages: [
      { id: 'c1', role: 'user', at: minutesAgo(70), text: 'Na semana 6 do avançado (deload) o volume tem que cair pela metade. Hoje só a carga cai; as séries continuam iguais.' },
      { id: 'c2', role: 'operator', at: minutesAgo(58), text: 'Mandei o plano: semana 6 com metade das séries nos 3 geradores avançados. Fico parado até você aprovar.' },
      { id: 'c3', role: 'user', at: minutesAgo(52), text: 'Aprovado.' },
      { id: 'c4', role: 'tool', tool: 'wtree', at: minutesAgo(51), text: 'wtree nxtag/w-032-deload-avancado em nxt-training-agents e nxtapp-vps → 2 worktrees criados' },
      { id: 'c5', role: 'tool', tool: 'Edit', at: minutesAgo(46), text: 'skills/nxt-lift-avancado/references/periodizacao.md (+14 −3)' },
      { id: 'c6', role: 'tool', tool: 'Edit', at: minutesAgo(44), text: 'packages/nxt-lift-advanced-script/src/periodization.ts (+9 −3)' },
      {
        id: 'c7',
        role: 'tool',
        at: minutesAgo(40),
        text: 'Aplicar o mesmo corte de séries nos outros 2 scripts avançados',
        delegation: {
          model: 'sonnet',
          task: 'aplicar o mesmo corte de séries nos outros 2 scripts avançados',
          state: 'done',
          seconds: 94,
          result: 'Mesmo patch aplicado em nxt-lift-advanced-wm-script e nxt-lift-advanced-lesao-script (+9 −3 em cada). Nenhum conflito.',
        },
      },
      { id: 'c8', role: 'operator', at: minutesAgo(38), text: 'Alteração feita. Você pode testar com este trabalho: gerei os 7 cenários para comparar.' },
      { id: 'c9', role: 'tool', tool: 'Edit', at: minutesAgo(6), text: 'packages/nxt-lift-advanced-script/test/deload.test.ts (+14)' },
      {
        id: 'c10',
        role: 'tool',
        at: minutesAgo(5),
        text: 'Rodar pnpm verify nos 3 scripts avançados',
        delegation: { model: 'haiku', task: 'rodar `pnpm verify` nos 3 scripts avançados', state: 'done', seconds: 61, result: '42/42 verde nos 3 scripts. O teste novo do deload passou.' },
      },
      { id: 'c11', role: 'operator', at: minutesAgo(4), text: 'Adicionei um teste do deload e o verify passou. Como mudei depois do seu último teste, vale testar de novo antes de validar.' },
    ],
  },
  ready: [
    { id: 'r-plan', label: 'Plano aprovado por você', done: true, evidence: 'há 52 min' },
    { id: 'r1', label: 'Worktrees sem alterações pendentes', done: true },
    { id: 'r3', label: '`pnpm verify` verde', done: true, evidence: '42/42 nos 3 scripts (delegado para Haiku)' },
    { id: 'r-tested', label: 'Testado por você depois da última alteração', done: false, evidence: 'última alteração há 6 min · seu último teste foi há 31 min, antes dela' },
    { id: 'r5', label: 'Nenhum comando de deploy executado', done: true },
  ],
  flow: {
    phase: 'alterando',
    lastChangeAt: minutesAgo(6),
    lastTestAt: minutesAgo(31),
    plan: {
      status: 'approved',
      sentAt: minutesAgo(58),
      approvedAt: minutesAgo(52),
      approvedBy: 'você',
      revisions: [],
      forStudent: ['Na semana 6 (deload) do avançado, cada exercício tem metade das séries (ex.: 4 → 2), além da carga 20% menor.', 'As semanas 1 a 5 não mudam.'],
      why: 'O deload serve para recuperar; com as mesmas séries o volume quase não cai e o aluno chega cansado no próximo ciclo.',
      repos: [
        { repo: 'agents', why: 'a regra de periodização da skill avançado' },
        { repo: 'mastra', why: 'os 3 scripts avançados que montam as séries' },
      ],
      files: [
        { repo: 'agents', path: 'skills/nxt-lift-avancado/references/periodizacao.md', what: 'regra do deload' },
        { repo: 'mastra', path: 'packages/nxt-lift-advanced-script/src/periodization.ts', what: 'séries da semana 6' },
        { repo: 'mastra', path: 'packages/nxt-lift-advanced-wm-script/src/periodization.ts', what: 'mesma regra' },
        { repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/periodization.ts', what: 'mesma regra' },
      ],
      howToTest: ['Gerar a semana 6 dos cenários avançados no ar × neste trabalho.', 'Conferir metade das séries só na semana 6.', '`pnpm verify` dos 3 scripts verde.'],
    },
  },
}

export const flowDetails: WorkDetail[] = [investigating, planWaiting, changing]
