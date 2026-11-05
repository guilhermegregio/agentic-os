import { hoursAgo, minutesAgo, daysAgo } from '~/mock/clock'
import { flowDetails, withFlow, type MockDetail } from './flow.mock'
import type { Work, WorkDetail } from './types'

const wt = (repo: 'app' | 'mastra' | 'agents', branch: string) => {
  const dir = { app: 'nxt-app-workout', mastra: 'nxtapp-vps', agents: 'nxt-training-agents' }[repo]
  return `~/code/worktrees/${dir}-${branch.replaceAll('/', '-')}`
}

function stub(w: Omit<MockDetail, 'worktrees' | 'tasks' | 'session' | 'ready' | 'runs'>): MockDetail {
  return { ...w, worktrees: [], tasks: [], session: { id: `sess_${w.id.slice(2)}`, model: 'claude-opus-5-5', state: w.status === 'working' ? 'streaming' : w.status === 'waiting-human' ? 'waiting' : 'idle', messages: [] }, ready: [], runs: [] }
}

const raw: MockDetail[] = [
  {
    id: 'w-014',
    title: 'Avançado com lesão: limitação de ombro no aquecimento e na escolha de empurrar',
    product: 'weight-training',
    step: 4,
    ask: 'Na semana 3 do avançado com lesão de ombro ainda aparece Desenvolvimento com Halteres. Tirar empurrar acima da cabeça quando o ombro dói, inclusive no aquecimento.',
    impact: [
      { place: 'anamnese', label: 'Pergunta “limitação articular” (sem mudança)', state: 'n/a' },
      { place: 'skill', label: 'Skill avançado com lesão — regra de ombro', state: 'done' },
      { place: 'script', label: 'Script avançado com lesão — filtro de empurrar', state: 'done' },
      { place: 'script', label: 'Script de aquecimento — sem Arnold Press com ombro ativo', state: 'todo', note: 'achado na semana 4' },
      { place: 'cards', label: 'Formato de saída (sem mudança)', state: 'n/a' },
    ],
    tests: { scenarios: 7, better: 2, worse: 1, same: 4 },
    kind: 'atualizar-agent',
    repos: ['agents', 'mastra'],
    status: 'working',
    branch: 'feat/avancado-lesao-ombro',
    plan: { id: 'nxt-avancado-lesao-ombro', vault: 'vault-nxt', tasksDone: 2, tasksTotal: 5 },
    updatedAt: minutesAgo(2),
    lastMessage: 'Rodando grade_runs.py na skill com as 6 semanas…',
    worktrees: [
      {
        repo: 'agents',
        path: wt('agents', 'feat/avancado-lesao-ombro'),
        branch: 'feat/avancado-lesao-ombro',
        base: 'main@4e1a9c2',
        ahead: 3,
        behind: 0,
        dirty: 2,
        diff: {
          files: 5,
          insertions: 148,
          deletions: 37,
          top: [
            { path: 'skills/nxt-lift-avancado-lesao/references/limitacoes-articulares.md', insertions: 82, deletions: 12, status: 'M' },
            { path: 'skills/nxt-lift-avancado-lesao/SKILL.md', insertions: 21, deletions: 9, status: 'M' },
            { path: 'skills/nxt-lift-avancado-lesao/evals/evals.json', insertions: 34, deletions: 0, status: 'M' },
            { path: 'skills/nxt-lift-avancado-lesao/scripts/grade_runs.py', insertions: 11, deletions: 16, status: 'M' },
          ],
        },
      },
      {
        repo: 'mastra',
        path: wt('mastra', 'feat/avancado-lesao-ombro'),
        branch: 'feat/avancado-lesao-ombro',
        base: 'main@b71d0e8',
        ahead: 1,
        behind: 2,
        dirty: 0,
        diff: {
          files: 2,
          insertions: 19,
          deletions: 4,
          top: [
            { path: 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts', insertions: 17, deletions: 4, status: 'M' },
            { path: 'packages/nxt-lift-advanced-lesao-script/test/shoulder.test.ts', insertions: 2, deletions: 0, status: 'A' },
          ],
        },
      },
    ],
    tasks: [
      { id: 'T01', title: 'Vocabulário de limitação de ombro na skill', status: 'done' },
      { id: 'T02', title: 'Filtro de empurrar acima da cabeça no script', status: 'done' },
      { id: 'T03', title: 'Evals: 3 casos novos de ombro (active/healed)', status: 'doing' },
      { id: 'T04', title: 'Gerar 6 semanas no Lab e validar cards', status: 'todo' },
      { id: 'T05', title: 'Pronto para validar (humano)', status: 'todo', gate: 'human' },
    ],
    session: {
      id: 'sess_7f3a',
      model: 'claude-opus-5-5',
      state: 'streaming',
      messages: [
        { id: 'm1', role: 'user', at: minutesAgo(41), text: 'Na semana 3 do avançado-lesão com ombro ativo ainda aparece Desenvolvimento com Halteres. Ajusta skill e script, sem mexer no app.' },
        { id: 'm2', role: 'operator', at: minutesAgo(40), text: 'Entendido. Vou: (1) ampliar `limitacoes-articulares.md` com a regra de empurrar vertical para `shoulder` + `active`; (2) espelhar no `injury-filter.ts` do script; (3) adicionar 3 evals. Tudo em worktree, sem deploy.' },
        { id: 'm3', role: 'tool', tool: 'wtree', at: minutesAgo(39), text: 'wtree feat/avancado-lesao-ombro em nxt-training-agents e nxtapp-vps → 2 worktrees criados' },
        { id: 'm4', role: 'tool', tool: 'Edit', at: minutesAgo(31), text: 'skills/nxt-lift-avancado-lesao/references/limitacoes-articulares.md (+82 −12)' },
        { id: 'm5', role: 'guard', at: minutesAgo(18), text: 'Negado pelo guard de deploy: `make seed-skills-prod` (deny-list). O agent prepara e para.' },
        { id: 'm6', role: 'operator', at: minutesAgo(17), text: 'Ok, não vou registrar a skill em prod. Sigo com os evals locais.' },
        { id: 'm7', role: 'tool', tool: 'Bash', at: minutesAgo(3), text: 'python scripts/grade_runs.py --skill nxt-lift-avancado-lesao --weeks 1-6' },
        { id: 'm8', role: 'operator', at: minutesAgo(2), text: 'Rodando grade_runs.py na skill com as 6 semanas…' },
      ],
    },
    ready: [
      { id: 'r1', label: 'Worktrees sem alterações pendentes', done: false, evidence: '2 arquivos sujos em agents' },
      { id: 'r2', label: 'grade_runs.py ≥ base (pass-rate)', done: false },
      { id: 'r3', label: '`pnpm verify` verde no script', done: true, evidence: 'nxt-lift-advanced-lesao-script · 14/14' },
      { id: 'r4', label: 'Drift checks verdes', done: true },
      { id: 'r5', label: '6 semanas geradas no Lab com cards ok', done: false },
      { id: 'r6', label: 'Nenhum comando de deploy executado', done: true, evidence: '1 tentativa negada pelo guard' },
    ],
    runs: ['run-0142', 'run-0139'],
  },
  stub({
    id: 'w-013',
    title: 'Anamnese de musculação: nova limitação “punho”',
    product: 'weight-training',
    step: 3,
    ask: 'Adicionar “punho” nas limitações articulares da musculação, para quem tem dor no punho não receber pegadas que forçam.',
    kind: 'anamnese',
    repos: ['app', 'mastra', 'agents'],
    status: 'waiting-human',
    branch: 'feat/anamnese-wrist',
    plan: { id: 'nxt-anamnese-wrist', vault: 'vault-nxt', tasksDone: 3, tasksTotal: 6 },
    updatedAt: minutesAgo(26),
    lastMessage: 'Preciso de decisão: “punho” bloqueia pegada pronada ou só reduz carga?',
    impact: [
      { place: 'anamnese', label: 'Nova opção “Punho” na anamnese', state: 'done' },
      { place: 'preferencias', label: 'Preferências do plano (mesma lista)', state: 'done' },
      { place: 'resumo', label: 'Resumo do plano (não mostra limitações)', state: 'n/a' },
      { place: 'mastra', label: 'Validação do Mastra aceitar “wrist”', state: 'todo', note: 'sem isso a geração falha' },
      { place: 'script', label: 'Scripts “com lesão” tratarem punho', state: 'todo' },
      { place: 'skill', label: 'Skills “com lesão” com regras de punho', state: 'done' },
    ],
  }),
  stub({
    id: 'w-016',
    title: 'Força p/ Corredores: preferências com as opções certas de objetivo e foco',
    product: 'strength-runners',
    step: 2,
    ask: 'Na tela de preferências da Força para Corredores aparece “performance” e “athlete” em vez do texto. Corrigir e deixar o aluno alterar as perguntas que são só desse produto.',
    kind: 'anamnese',
    repos: ['app'],
    status: 'waiting-human',
    branch: 'fix/sr-preferences',
    plan: { id: 'nxt-sr-preferences', vault: 'vault-nxt', tasksDone: 0, tasksTotal: 4 },
    updatedAt: minutesAgo(8),
    lastMessage: 'Plano pronto. Aprova? Proponho liberar só pliometria, LPO e equipamento nas preferências.',
    impact: [
      { place: 'preferencias', label: 'Objetivo e Foco com as listas de Força p/ Corredores', state: 'todo' },
      { place: 'resumo', label: '“Foco” no resumo mostrar o texto, não o código', state: 'todo' },
      { place: 'preferencias', label: 'Liberar pliometria, LPO e equipamento', state: 'todo', note: 'decisão sua' },
      { place: 'mastra', label: 'Validação do Mastra (sem mudança)', state: 'n/a' },
    ],
  }),
  stub({
    id: 'w-012',
    title: 'Mobilidade vira script (sem IA)',
    product: 'weight-training',
    step: 5,
    ask: 'Trocar a skill de mobilidade por um script, igual fizemos com os níveis, mantendo o mesmo resultado.',
    kind: 'skill→script',
    repos: ['agents', 'mastra'],
    status: 'ready-to-validate',
    branch: 'feat/mobility-script',
    plan: { id: 'nxt-mobility-script', vault: 'vault-nxt', tasksDone: 6, tasksTotal: 7 },
    updatedAt: hoursAgo(3),
    lastMessage: 'Pronto para você validar: 6/6 semanas, verify 22/22, 97% igual à skill.',
    impact: [
      { place: 'script', label: 'Novo nxt-lift-mobility-script', state: 'done' },
      { place: 'mastra', label: 'Workflow usa o script no passo de mobilidade', state: 'done' },
      { place: 'cards', label: 'Formato de saída igual', state: 'done' },
    ],
    tests: { scenarios: 7, better: 1, worse: 0, same: 6 },
  }),
  stub({
    id: 'w-010',
    title: 'Corrida: opção de 120 min por sessão',
    product: 'running',
    step: 6,
    ask: 'Quem treina para maratona precisa poder escolher 2 horas por sessão.',
    kind: 'anamnese',
    repos: ['app', 'mastra'],
    status: 'ready-to-ship',
    branch: 'feat/run-120min',
    plan: { id: 'nxt-run-120min', vault: 'vault-nxt', tasksDone: 5, tasksTotal: 5 },
    updatedAt: hoursAgo(6),
    lastMessage: 'Validado por você. Falta mergear app e mastra e publicar.',
    impact: [
      { place: 'anamnese', label: 'Nova opção “120 min” na anamnese', state: 'done' },
      { place: 'preferencias', label: 'Preferências do plano', state: 'done' },
      { place: 'resumo', label: 'Resumo mostra “120 min”', state: 'done' },
      { place: 'mastra', label: 'Validação aceita 120', state: 'done' },
      { place: 'script', label: 'Script de corrida monta sessão longa', state: 'done' },
    ],
    tests: { scenarios: 3, better: 1, worse: 0, same: 2 },
    ship: {
      approvedAt: hoursAgo(6),
      approvedBy: 'Guilherme',
      merges: [
        { repo: 'app', branch: 'feat/run-120min', commits: 3 },
        { repo: 'mastra', branch: 'feat/run-120min', commits: 2 },
      ],
      deploySteps: ['Mergear mastra primeiro (validação aceita 120 antes do app oferecer)', 'Deploy do Mastra na VPS', 'Mergear e publicar o app'],
    },
  }),
  stub({
    id: 'w-011',
    title: 'Conserto: verificação automática dos scripts apontava para arquivo que não existe',
    product: 'weight-training',
    step: 6,
    ask: 'O pnpm verify dos scripts de musculação está quebrado. Arrumar.',
    kind: 'sync',
    repos: ['mastra'],
    status: 'ready-to-ship',
    branch: 'fix/verify-paths',
    plan: { id: 'nxt-verify-paths', vault: 'vault-nxt', tasksDone: 2, tasksTotal: 2 },
    updatedAt: hoursAgo(20),
    impact: [{ place: 'script', label: 'verify.ts dos 6 scripts', state: 'done' }],
    ship: {
      approvedAt: hoursAgo(19),
      approvedBy: 'Guilherme',
      merges: [{ repo: 'mastra', branch: 'fix/verify-paths', commits: 1 }],
      deploySteps: ['Mergear no nxtapp-vps (não muda o treino; sem deploy necessário)'],
    },
  }),
  stub({
    id: 'w-009',
    title: 'Força p/ Corredores: versão avançada (pro)',
    product: 'strength-runners',
    step: 3,
    ask: 'Criar uma versão mais puxada para corredores avançados.',
    kind: 'novo-agent',
    repos: ['mastra', 'agents', 'app'],
    status: 'stale',
    branch: 'feat/strength-runners-pro',
    plan: { id: 'nxt-strength-runners-pro', vault: 'vault-nxt', tasksDone: 1, tasksTotal: 8 },
    updatedAt: daysAgo(9),
    lastMessage: 'Parado há 9 dias; o worktree do mastra está 41 commits atrás da main.',
    impact: [],
  }),
  stub({
    id: 'w-008',
    title: 'Aquecimento sem cardio para quem tem menos de 30 min',
    product: 'weight-training',
    step: 7,
    ask: 'Quem tem menos de 30 minutos não deveria gastar 5 minutos de bike no aquecimento.',
    kind: 'atualizar-agent',
    repos: ['mastra'],
    status: 'published',
    branch: 'feat/warmup-under-30',
    plan: { id: 'nxt-warmup-under-30', vault: 'vault-nxt', tasksDone: 4, tasksTotal: 4 },
    updatedAt: daysAgo(2),
    lastMessage: 'Na main desde 28/10.',
    impact: [{ place: 'script', label: 'Script de aquecimento', state: 'done' }],
  }),
  stub({
    id: 'w-020',
    title: 'Regras iniciante: proposta a partir de 2 anexos',
    product: 'weight-training',
    step: 1,
    ask: 'O coach mandou a planilha nova e a foto do quadro com a periodização. Atualizar o iniciante conforme os anexos.',
    about: 'mudar:nxt-lift-iniciante',
    kind: 'regras',
    repos: [],
    status: 'waiting-human',
    branch: 'nxtag/w-020-regras-iniciante',
    plan: { id: 'nxtag-w-020-regras-iniciante', vault: 'nxt', tasksDone: 0, tasksTotal: 0 },
    updatedAt: minutesAgo(4),
    lastMessage: 'Montei a proposta: 3 mudanças (2 da planilha, 1 da foto). Na foto, o RIR da semana 2 está ilegível — qual o valor?',
    impact: [],
    rules: { generator: 'nxt-lift-iniciante', changes: [], mode: 'mudar', hasSource: true, checklist: [], parity: [] },
    attachments: [
      { n: 1, name: 'Tier list iniciante v3.xlsx', size: 48_211, kind: 'xlsx', warnings: [] },
      { n: 2, name: 'quadro-periodizacao.jpg', size: 1_843_002, kind: 'image', warnings: [] },
    ],
    proposal: {
      status: 'proposed',
      at: minutesAgo(4),
      revisions: [],
      items: [
        { change: { kind: 'tier', exercise: 'Leg Press 45°', from: 'A', to: 'S' }, from: 'Tier list iniciante v3.xlsx', summary: '“Leg Press 45°”: tier A → S' },
        { change: { kind: 'add', exercise: 'Leg Press Unilateral', tier: 'B', group: 'Quadríceps', video: null }, from: 'Tier list iniciante v3.xlsx', summary: 'Adicionar “Leg Press Unilateral”: — → tier B (Quadríceps) · sem vídeo' },
        { change: { kind: 'period', week: 4, field: 'sets', tier: 'B', from: '3', to: '2' }, from: 'quadro-periodizacao.jpg', summary: 'Semana 4, séries do tier B: 3 → 2' },
      ],
      questions: ['Na foto, a coluna de RIR da semana 2 está ilegível: é 2 ou 3?', 'A planilha cita “Remada Cavalinho”, que não está no catálogo do app: é a “Remada Baixa”?'],
    },
  }),
  stub({
    id: 'w-021',
    title: 'Produto novo: Kettlebell em Casa',
    product: 'weight-training',
    step: 2,
    ask: 'Produto de kettlebell para treinar em casa, 2 a 4 vezes por semana, com 3 tiers.',
    kind: 'novo-produto',
    repos: ['agents', 'mastra', 'app'],
    status: 'waiting-human',
    branch: 'nxtag/w-021-kettlebell-home',
    plan: { id: 'nxtag-w-021-kettlebell-home', vault: 'nxt', tasksDone: 1, tasksTotal: 9 },
    updatedAt: minutesAgo(12),
    lastMessage: 'Gravei skills/kettlebell-home/rules.json e escrevi a spec. Pode validar a spec antes de eu seguir para o protótipo?',
    impact: [],
    newProduct: { name: 'Kettlebell em Casa', slug: 'kettlebell-home', modality: 'Musculação em casa', baseFamily: 'nxt-lift' },
  }),
  // protótipo do fluxo do trabalho (investigando → plano → alterando/testando)
  ...flowDetails,
]

// Trabalhos sem detalhe escrito à mão ganham worktrees/tasks genéricos (só para o protótipo).
for (const d of raw) {
  if (d.worktrees.length || flowDetails.includes(d)) continue
  d.worktrees = d.repos.map((repo, i) => ({
    repo,
    path: wt(repo, d.branch),
    branch: d.branch,
    base: `main@${['9a3f1c0', '1be77d4', 'c02e5a9'][i]}`,
    ahead: d.status === 'published' ? 0 : d.status === 'stale' ? 1 : 2 + i,
    behind: d.status === 'stale' ? 41 : 0,
    dirty: 0,
    diff: { files: 3 - i, insertions: 60 - i * 20, deletions: 8, top: [] },
  }))
  d.tasks = Array.from({ length: d.plan.tasksTotal }, (_, i) => ({
    id: `T0${i + 1}`,
    title: i === d.plan.tasksTotal - 1 ? 'Pronto para validar (humano)' : `Task ${i + 1} do plano ${d.plan.id}`,
    status: i < d.plan.tasksDone ? 'done' : i === d.plan.tasksDone && d.status === 'working' ? 'doing' : 'todo' as const,
    gate: i === d.plan.tasksTotal - 1 ? 'human' : undefined,
  }))
  d.session.messages = [
    { id: 'm0', role: 'user', at: d.updatedAt, text: d.ask },
    ...(d.lastMessage ? [{ id: 'm1', role: 'operator' as const, at: d.updatedAt, text: d.lastMessage }] : []),
  ]
  d.ready = [
    { id: 'r1', label: 'Worktrees sem alterações pendentes', done: true },
    { id: 'r2', label: 'Testes ≥ versão no ar', done: d.step >= 5 },
    { id: 'r3', label: '`pnpm verify` verde', done: d.step >= 5 },
    { id: 'r4', label: 'Perguntas pareadas em todos os lugares', done: d.impact.every((x) => x.state !== 'todo') },
    { id: 'r5', label: 'Nenhum comando de deploy executado', done: true },
  ]
}

export const details: WorkDetail[] = raw.map(withFlow)

export const works: Work[] = details.map(({ worktrees: _w, tasks: _t, session: _s, ready: _r, runs: _ru, impact: _i, tests: _te, ship: _sh, workPlan: _wp, progress: _pg, lastChangeAt: _lc, lastHumanTestAt: _lh, testLink: _tl, ...w }) => w)

// Resposta "streaming" do operador no mock: chega em pedaços.
export const streamReply = (prompt: string) =>
  `Recebido: “${prompt.slice(0, 80)}”. Vou aplicar no worktree do trabalho, rodar os graders e te aviso quando o checklist “pronto para validar” fechar. Nada de deploy.`
