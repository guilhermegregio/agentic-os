// Mock do fluxo do trabalho (plano agentic-nxt-fluxo-do-trabalho): os três momentos —
// investigando (só leitura), plano esperando você e alterando/testando — e `withFlow`,
// que dá a todo trabalho do mock o mesmo shape do real (`workPlan`, `progress`,
// `lastChangeAt`, `lastHumanTestAt`, `testLink`). As etapas seguem `server/works/plan.ts`.
import { hoursAgo, minutesAgo } from '~/mock/clock'
import { REPOS, type RepoKey } from '~/lib/types'
import type { ReadyItem, Stage, StageState, WorkDetail, WorkPlan, WorkProgress } from './types'

/** Detalhe do mock antes de `withFlow` (o que é derivado pode faltar). */
export type MockDetail = Omit<WorkDetail, 'workPlan' | 'progress' | 'testLink'> & Partial<Pick<WorkDetail, 'workPlan' | 'progress' | 'testLink'>>

const wt = (dir: string, branch: string) => `~/code/worktrees/${dir}-${branch.replaceAll('/', '-')}`

const base = { runs: [], impact: [] } satisfies Partial<WorkDetail>
const reads = new Map<string, { repo: RepoKey; files: number }[]>()

/** (a) Investigando: lê as mains e responde no chat. Sem plano, sem worktree. */
const investigating: MockDetail = {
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
        role: 'delegation',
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
        role: 'delegation',
        at: minutesAgo(1),
        text: 'Gerar 2 cenários de 30 min no que está no ar e medir o tempo total',
        delegation: { model: 'haiku', task: 'gerar 2 cenários de 30 min no que está no ar e medir o tempo total', state: 'running' },
      },
    ],
  },
}
reads.set('w-030', [
  { repo: 'agents', files: 9 },
  { repo: 'mastra', files: 4 },
])

/** (b) Plano enviado: o assistente parou e espera você aprovar ou pedir ajuste. */
const planWaiting: MockDetail = {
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
        role: 'delegation',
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
  workPlan: {
    status: 'proposed',
    origin: 'plan',
    proposedAt: minutesAgo(3),
    revisions: [],
    change: [
        'Quem marca dor no punho deixa de receber rosca inversa e remada com barra pronada.',
        'No lugar, recebe a mesma puxada com halteres em pegada neutra (palmas viradas uma para a outra).',
        'Quem não marca dor no punho continua recebendo o treino de hoje, sem mudança.',
      ],
    why: 'A pegada pronada com barra força o punho dobrado para trás. Hoje só o aquecimento respeita a dor no punho; a escolha dos exercícios principais não olha para ela.',
    repos: ['agents', 'mastra'],
    repoWhy: {
      agents: 'as regras das skills “com lesão” (o texto que explica a troca)',
      mastra: 'os scripts “com lesão” que de fato escolhem os exercícios',
    },
    files: [
      { repo: 'agents', path: 'skills/nxt-lift-avancado-lesao/references/limitacoes-articulares.md', note: 'regra do punho para pegada pronada' },
      { repo: 'agents', path: 'skills/nxt-lift-intermediario-lesao/references/limitacoes-articulares.md', note: 'mesma regra' },
      { repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts', note: 'filtro: punho ativo tira barra pronada' },
      { repo: 'mastra', path: 'packages/nxt-lift-intermediate-lesao-script/src/injury-filter.ts', note: 'mesmo filtro' },
      { repo: 'mastra', path: 'packages/nxt-lift-beginner-lesao-script/src/injury-filter.ts', note: 'mesmo filtro (preventivo)' },
    ],
    test: [
      'Gerar os 7 cenários de musculação no que está no ar e neste trabalho (tela Testar).',
      'Conferir que nos 2 cenários com dor no punho não aparece barra pronada.',
      'Conferir que os 5 cenários sem dor no punho ficam iguais ao que está no ar.',
      '`pnpm verify` dos 3 scripts “com lesão” verde.',
    ],
  },
}
reads.set('w-031', [
  { repo: 'agents', files: 11 },
  { repo: 'mastra', files: 6 },
])

/** (c) Alterando/testando: plano aprovado, worktrees criados, arquivos alterados. */
const changing: MockDetail = {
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
        role: 'delegation',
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
        role: 'delegation',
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
    { id: 'tested', label: 'Testado por você depois da última alteração', done: false, evidence: 'última alteração há 6 min · seu último teste (há 31 min) é de antes dela' },
    { id: 'r5', label: 'Nenhum comando de deploy executado', done: true },
  ],
  lastChangeAt: minutesAgo(6),
  lastHumanTestAt: minutesAgo(31),
  workPlan: {
    status: 'accepted',
    origin: 'plan',
    proposedAt: minutesAgo(58),
    approvedAt: minutesAgo(52),
    approvedBy: 'você',
    revisions: [],
    change: ['Na semana 6 (deload) do avançado, cada exercício tem metade das séries (ex.: 4 → 2), além da carga 20% menor.', 'As semanas 1 a 5 não mudam.'],
    why: 'O deload serve para recuperar; com as mesmas séries o volume quase não cai e o aluno chega cansado no próximo ciclo.',
    repos: ['agents', 'mastra'],
    repoWhy: {
      agents: 'a regra de periodização da skill avançado',
      mastra: 'os 3 scripts avançados que montam as séries',
    },
    files: [
      { repo: 'agents', path: 'skills/nxt-lift-avancado/references/periodizacao.md', note: 'regra do deload' },
      { repo: 'mastra', path: 'packages/nxt-lift-advanced-script/src/periodization.ts', note: 'séries da semana 6' },
      { repo: 'mastra', path: 'packages/nxt-lift-advanced-wm-script/src/periodization.ts', note: 'mesma regra' },
      { repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/periodization.ts', note: 'mesma regra' },
    ],
    test: ['Gerar a semana 6 dos cenários avançados no ar × neste trabalho.', 'Conferir metade das séries só na semana 6.', '`pnpm verify` dos 3 scripts verde.'],
  },
}

export const flowDetails: MockDetail[] = [investigating, planWaiting, changing]

// --- o que o servidor deriva, no mock -------------------------------------------------

const STAGE_LABELS = ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar'] as const
const PHASES = ['investigando', 'plano', 'alterando', 'testando', 'validando', 'pronto', 'no-ar'] as const
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const NONE: WorkPlan = { status: 'none', origin: 'plan', change: [], why: '', repos: [], files: [], test: [], revisions: [] }

/** Plano dos trabalhos do mock escritos antes deste fluxo: derivado do passo, da proposta e do diff. */
function legacyPlan(d: MockDetail): WorkPlan {
  if (d.proposal) {
    const p = d.proposal
    return {
      ...NONE,
      status: p.status === 'waiting' ? 'none' : p.status,
      origin: 'proposal',
      change: p.items.map((i) => i.summary),
      why: d.ask,
      test: ['rules-parity verde no worktree para o gerador tocado'],
      revisions: p.revisions,
      questions: p.questions,
      ...(p.at ? { proposedAt: p.at } : {}),
      ...(p.acceptedAt ? { approvedAt: p.acceptedAt } : {}),
    }
  }
  if (d.step < 2) return NONE
  return {
    status: d.step === 2 ? 'proposed' : 'accepted',
    origin: 'plan',
    change: d.impact.filter((x) => x.state !== 'n/a').map((x) => x.label).slice(0, 4).concat(d.impact.length ? [] : [d.ask]),
    why: d.ask,
    repos: d.repos,
    files: d.worktrees.flatMap((t) => t.diff.top.map((f) => ({ repo: t.repo, path: f.path, note: '' }))),
    test: ['Gerar os cenários do produto no que está no ar e neste trabalho (tela Testar).'],
    revisions: [],
    proposedAt: hoursAgo(30),
    ...(d.step > 2 ? { approvedAt: hoursAgo(29), approvedBy: 'você' } : {}),
  }
}

const fmt = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/** Etapas como `progressOf` do servidor: cada uma com o fato, o que acontece ou o que o app cobra. */
export function mockProgress(d: Omit<MockDetail, 'progress'> & { workPlan: WorkPlan }): WorkProgress {
  const plan = d.workPlan
  const accepted = plan.status === 'accepted'
  const changedFiles = d.worktrees.reduce((n, t) => n + t.diff.files, 0)
  const changed = changedFiles > 0
  const shipped = !!d.ship
  const published = d.status === 'published'
  const tested = !!d.lastChangeAt && !!d.lastHumanTestAt && d.lastHumanTestAt > d.lastChangeAt
  const r = reads.get(d.id) ?? []
  const facts = `${plural(d.worktrees.length, 'worktree criado', 'worktrees criados')} · ${plural(changedFiles, 'arquivo alterado', 'arquivos alterados')}`
  const read = r.length ? r.map((x) => `${plural(x.files, 'arquivo lido', 'arquivos lidos')} em ${REPOS[x.repo].label}`).join(' · ') : 'nenhum arquivo lido ainda'
  const done = [plan.status !== 'none' || changed || shipped, accepted || shipped, (accepted && changed) || shipped, (d.step >= 5 && accepted) || shipped, shipped, published, published]
  const current = done.findIndex((x) => !x)
  const state = (k: number): StageState => (done[k] ? 'done' : k === current ? 'current' : 'todo')
  const texts = [
    done[0] ? `investigou só lendo · ${read}` : `investigando — só leitura · nada é alterado nesta etapa · ${read}`,
    accepted
      ? 'aprovado por você'
      : shipped
        ? 'sem plano registrado (trabalho de antes deste fluxo)'
        : changed
          ? `falta o plano aprovado — já há ${plural(changedFiles, 'arquivo alterado', 'arquivos alterados')} e nenhuma escrita nova até você aprovar`
          : plan.status === 'proposed'
            ? 'esperando você aprovar ou pedir ajuste · nada é alterado antes do seu aceite'
            : plan.status === 'revising'
              ? 'ajuste pedido — o assistente está refazendo o plano'
              : 'o assistente manda o plano em linguagem simples e para até você decidir',
    shipped && !accepted ? facts : !accepted ? (changed ? `${facts} — travado até você aprovar o plano` : 'travado até você aprovar o plano') : !d.worktrees.length ? 'o assistente está criando os worktrees dos repos do plano' : facts,
    done[3]
      ? tested
        ? 'testado por você depois da última alteração · "Pronto para validar" fechado'
        : '"Pronto para validar" fechado'
      : !(accepted && changed)
        ? 'cobra um teste seu depois da última alteração'
        : tested
          ? 'testado por você depois da última alteração · falta fechar o "Pronto para validar"'
          : d.lastHumanTestAt
            ? 'seu último teste é de antes da última alteração — teste de novo com este trabalho'
            : 'falta você testar com este trabalho depois da última alteração',
    d.ship ? `validado por ${d.ship.approvedBy}` : done[3] ? 'pronto para você validar' : 'abre quando o "Pronto para validar" fechar',
    published ? 'mergeado na main e publicado' : d.ship ? 'falta mergear na main e publicar' : 'vem depois da sua validação',
    published ? 'na main — é o que os alunos recebem' : 'vem depois que você mergeia e publica',
  ]
  const at = [plan.proposedAt, plan.approvedAt, d.lastChangeAt, tested ? d.lastHumanTestAt : undefined, d.ship?.approvedAt, undefined, undefined]
  const stages: Stage[] = STAGE_LABELS.map((label, k) => ({ label, state: state(k), text: texts[k], ...(done[k] && at[k] ? { at: at[k] } : {}) }))
  const k = current < 0 ? 6 : current
  const headline =
    current === 0
      ? 'investigando — só leitura. Nada é alterado nesta etapa.'
      : current === 1
        ? changed
          ? `falta o plano aprovado — ${facts}. Nenhuma escrita nova até você aprovar um plano.`
          : plan.status === 'proposed'
            ? 'plano para você aprovar — o assistente está parado esperando você. Nada é alterado antes do seu aceite.'
            : plan.status === 'revising'
              ? 'ajuste pedido — o assistente está refazendo o plano. A escrita continua travada.'
              : 'o assistente está montando o plano. Nada é alterado antes do seu aceite.'
        : texts[k]
  return { phase: PHASES[k], headline, current: current < 0 ? 7 : current + 1, reads: r, stages }
}

/** Item cobrado do "Pronto para validar" (mesmo id e textos do servidor). */
function testedItem(d: MockDetail): ReadyItem {
  const done = !!d.lastChangeAt && !!d.lastHumanTestAt && d.lastHumanTestAt > d.lastChangeAt
  const evidence = !d.lastChangeAt
    ? 'nenhuma alteração ainda'
    : !d.lastHumanTestAt
      ? `última alteração ${fmt(d.lastChangeAt)} · você ainda não testou com este trabalho`
      : done
        ? `última alteração ${fmt(d.lastChangeAt)} · seu último teste ${fmt(d.lastHumanTestAt)}`
        : `última alteração ${fmt(d.lastChangeAt)} · seu último teste (${fmt(d.lastHumanTestAt)}) é de antes dela`
  return { id: 'tested', label: 'Testado por você depois da última alteração', done, evidence }
}

/** Dá ao detalhe do mock o shape do real: plano, etapas, última alteração/teste e o link do Testar. */
export function withFlow(d: MockDetail): WorkDetail {
  const workPlan = d.workPlan ?? legacyPlan(d)
  const changed = d.worktrees.some((t) => t.diff.files > 0)
  // trabalhos do mock de antes deste fluxo: alteração e teste seu coerentes com o passo
  const times = d.lastChangeAt || !changed ? {} : { lastChangeAt: hoursAgo(5), ...(d.step >= 5 ? { lastHumanTestAt: hoursAgo(4) } : {}) }
  const x = { ...d, ...times, workPlan }
  const ready = x.ready.length && changed && !x.ready.some((r) => r.id === 'tested') ? [...x.ready, testedItem(x)] : x.ready
  return { ...x, ready, progress: mockProgress(x), testLink: `/products/${d.product}?tab=testar&work=${d.id}` }
}
