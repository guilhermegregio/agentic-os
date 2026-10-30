import { hoursAgo, minutesAgo, daysAgo } from '~/mock/clock'
import type { Work, WorkDetail } from './types'

const wt = (repo: 'app' | 'mastra' | 'agents', branch: string) => {
  const dir = { app: 'nxt-app-workout', mastra: 'nxtapp-vps', agents: 'nxt-training-agents' }[repo]
  return `~/code/worktrees/${dir}-${branch.replaceAll('/', '-')}`
}

export const details: WorkDetail[] = [
  {
    id: 'w-014',
    title: 'Avançado com lesão: limitação de ombro no aquecimento e na escolha de empurrar',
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
  {
    id: 'w-013',
    title: 'Anamnese: nova limitação “punho” (wrist) no app, zod do Mastra e skills',
    kind: 'anamnese',
    repos: ['app', 'mastra', 'agents'],
    status: 'waiting-human',
    branch: 'feat/anamnese-wrist',
    plan: { id: 'nxt-anamnese-wrist', vault: 'vault-nxt', tasksDone: 3, tasksTotal: 6 },
    updatedAt: minutesAgo(26),
    lastMessage: 'Preciso de decisão: “punho” bloqueia pegada pronada ou só reduz carga?',
    worktrees: [],
    tasks: [],
    session: { id: 'sess_51c0', model: 'claude-opus-5-5', state: 'waiting', messages: [] },
    ready: [],
    runs: [],
  },
  {
    id: 'w-012',
    title: 'skill→script: nxt-lift-mobility vira determinístico (nxt-lift-mobility-script)',
    kind: 'skill→script',
    repos: ['agents', 'mastra'],
    status: 'ready-to-validate',
    branch: 'feat/mobility-script',
    plan: { id: 'nxt-mobility-script', vault: 'vault-nxt', tasksDone: 6, tasksTotal: 7 },
    updatedAt: hoursAgo(3),
    lastMessage: 'Pronto para validar: 6/6 semanas, verify 22/22, paridade 97% com a skill.',
    worktrees: [],
    tasks: [],
    session: { id: 'sess_2e9d', model: 'claude-opus-5-5', state: 'idle', messages: [] },
    ready: [],
    runs: [],
  },
  {
    id: 'w-011',
    title: 'Sync: verify.ts dos nxt-lift-*-script aponta para grade_runs.py inexistente',
    kind: 'sync',
    repos: ['mastra'],
    status: 'idle',
    branch: 'fix/verify-paths',
    plan: { id: 'nxt-verify-paths', vault: 'vault-nxt', tasksDone: 0, tasksTotal: 2 },
    updatedAt: hoursAgo(20),
    worktrees: [],
    tasks: [],
    session: { id: 'sess_a01b', model: 'claude-opus-5-5', state: 'idle', messages: [] },
    ready: [],
    runs: [],
  },
  {
    id: 'w-009',
    title: 'Novo agent: strength-runners avançado (workflow generate-microcycle-strength-runners-pro)',
    kind: 'novo-agent',
    repos: ['mastra', 'agents', 'app'],
    status: 'stale',
    branch: 'feat/strength-runners-pro',
    plan: { id: 'nxt-strength-runners-pro', vault: 'vault-nxt', tasksDone: 1, tasksTotal: 8 },
    updatedAt: daysAgo(9),
    lastMessage: 'Worktree do mastra 41 commits atrás da main.',
    worktrees: [],
    tasks: [],
    session: { id: 'sess_9c77', model: 'claude-opus-5-5', state: 'idle', messages: [] },
    ready: [],
    runs: [],
  },
]

// Trabalhos sem detalhe escrito à mão ganham worktrees/tasks genéricos (só para o protótipo).
for (const d of details) {
  if (d.worktrees.length) continue
  d.worktrees = d.repos.map((repo, i) => ({
    repo,
    path: wt(repo, d.branch),
    branch: d.branch,
    base: `main@${['9a3f1c0', '1be77d4', 'c02e5a9'][i]}`,
    ahead: d.status === 'stale' ? 1 : 2 + i,
    behind: d.status === 'stale' ? 41 : 0,
    dirty: 0,
    diff: { files: 3 - i, insertions: 60 - i * 20, deletions: 8, top: [] },
  }))
  d.tasks = Array.from({ length: d.plan.tasksTotal }, (_, i) => ({
    id: `T0${i + 1}`,
    title: i === d.plan.tasksTotal - 1 ? 'Pronto para validar (humano)' : `Task ${i + 1} do plano ${d.plan.id}`,
    status: i < d.plan.tasksDone ? 'done' : i === d.plan.tasksDone && d.status === 'working' ? 'doing' : 'todo',
    gate: i === d.plan.tasksTotal - 1 ? 'human' : undefined,
  }))
  if (d.lastMessage) d.session.messages = [{ id: 'm1', role: 'operator', at: d.updatedAt, text: d.lastMessage }]
  d.ready = [
    { id: 'r1', label: 'Worktrees sem alterações pendentes', done: true },
    { id: 'r2', label: 'Graders ≥ base', done: d.status === 'ready-to-validate' },
    { id: 'r3', label: '`pnpm verify` verde', done: d.status === 'ready-to-validate' },
    { id: 'r4', label: 'Drift checks verdes', done: d.status !== 'stale' },
    { id: 'r5', label: 'Nenhum comando de deploy executado', done: true },
  ]
}

export const works: Work[] = details.map(({ worktrees: _w, tasks: _t, session: _s, ready: _r, runs: _ru, ...w }) => w)

// Resposta "streaming" do operador no mock: chega em pedaços.
export const streamReply = (prompt: string) =>
  `Recebido: “${prompt.slice(0, 80)}”. Vou aplicar no worktree do trabalho, rodar os graders e te aviso quando o checklist “pronto para validar” fechar. Nada de deploy.`
