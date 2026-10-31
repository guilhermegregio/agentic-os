// Publicar (deploy) por RECEITA FIXA por repo. Espelha `server/deploy/service.ts` (shapes da
// API) e, só para o mock, `server/deploy/recipes.ts` (as receitas reais): mudou lá, muda aqui.
// Quem executa é sempre o servidor; o assistente nunca publica.
import { post } from '~/lib/http'
import { REPOS, type RepoKey } from '~/lib/types'
import type { WorkDetail } from './types'

export type StepView = { key: string; recipe: string; id: string; label: string; argv: string[]; cwd: string; prod?: boolean }

export type RecipeView = { id: string; label: string; repo: RepoKey; repoLabel: string; target: string; note?: string; hasRollback: boolean; steps: StepView[]; rollback?: StepView[] }

export type StepState = 'pending' | 'running' | 'ok' | 'failed' | 'skipped'

export type RunStep = StepView & { state: StepState; exitCode?: number | null; why?: string; output?: string; ms?: number }

export type RunView = {
  id: string
  kind: 'publish' | 'rollback'
  workId: string
  product: string
  state: 'running' | 'done' | 'failed'
  by: { id: string | null; name: string | null; role?: string | null }
  startedAt: string
  endedAt?: string
  totalMs?: number
  vars: { branch: string; tag?: string }
  steps: RunStep[]
  failedStep?: string
  rolledBack?: boolean
  of?: string
  rollbackAvailable: boolean
  manualUndo: string[]
}

export type PlanView = {
  workId: string
  product: string
  productName: string
  branch: string
  step: number
  ready: boolean
  enabled: boolean
  /** O servidor confere capacidade (falso só no servidor do e2e, montado sem acesso). */
  enforced: boolean
  recipes: RecipeView[]
  noRollback: string[]
  busy: { workId: string; kind: 'publish' | 'rollback' } | null
  last: RunView | null
  lastPublish: RunView | null
  /** Trabalho toca nxt-training-agents: aviso fixo de sincronização no nxtapp-vps depois de publicar. */
  syncNotice?: string
}

export type CheckResult = StepView & { ok: boolean; why?: string; value?: string; output: string; ms: number }

export type DryRunView = { workId: string; productName: string; ok: boolean; recipes: RecipeView[]; checks: CheckResult[]; noRollback: string[]; tag?: string }

export type LogEvent = { seq: number; at: string; kind: 'start' | 'recipe' | 'cmd' | 'out' | 'ok' | 'fail' | 'skip' | 'warn' | 'end'; text: string; step?: string }

export type DeployStatus = { enabled: boolean; enforced: boolean; busy: { workId: string; kind: 'publish' | 'rollback' } | null }

export const DISABLED = 'publicar está desligado neste servidor'

/** Mesmo texto de `AGENTS_SYNC_NOTICE` (`server/deploy/recipes.ts`), para o mock. */
export const AGENTS_SYNC_NOTICE =
  'As skills só valem em produção depois de empacotar (scripts/package-skills.sh → dist/), copiar para nxtapp-vps/specs/ e publicar a receita Skills.'

/**
 * "abrir trabalho de sincronização": um trabalho `sync` no nxtapp-vps, pelo serviço de
 * trabalhos que já existe (`POST /api/works`), com o contexto do que foi publicado.
 */
export const openAgentsSyncWork = (plan: Pick<PlanView, 'workId' | 'product' | 'productName' | 'branch' | 'syncNotice'>) =>
  post<{ id?: string; workId?: string }>(
    '/api/works',
    {
      kind: 'sync',
      product: plan.product,
      repos: ['mastra'],
      title: `Sincronizar as skills de ${plan.workId} no nxtapp-vps`,
      about: `publicar:sync-agents:${plan.workId}`,
      text: `Levar para produção as skills que ${plan.workId} (${plan.productName}) publicou em nxt-training-agents.`,
      context: [
        `${plan.workId} foi publicado em nxt-training-agents (branch ${plan.branch}, push para o GitHub).`,
        plan.syncNotice ?? AGENTS_SYNC_NOTICE,
        'Passos: rodar scripts/package-skills.sh no nxt-training-agents (gera dist/), copiar os .skill de dist/ para nxtapp-vps/specs/ no worktree deste trabalho e, depois de validado, publicar a receita Skills.',
      ].join('\n'),
    },
    () => ({ workId: 'w-021' }),
  )

/** Argv para mostrar (quem roda é o servidor, sem shell). */
export const printable = (argv: string[]) =>
  argv.map((a) => (/^[\w./:=@%+,<>-]+$/.test(a) ? a : /^[^"$`\\]*$/.test(a) ? `"${a}"` : `'${a.replaceAll("'", "'\\''")}'`)).join(' ')

// --- mock: as receitas reais, montadas como o servidor monta ------------------------------------

const MASTRA_HOST = 'nxtapp-vps'
const ssh = (remote: string) => ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', MASTRA_HOST, remote]
type Cmd = { id: string; label: string; argv: string[]; prod?: boolean }
type Recipe = { id: string; label: string; repo: RepoKey; target: string; note?: string; steps: Cmd[]; rollback?: Cmd[]; checks: Cmd[] }

const LABEL: Record<RepoKey, string> = { app: 'nxt-app-workout', mastra: 'nxtapp-vps', agents: 'nxt-training-agents' }
const clean = (r: RepoKey): Cmd => ({ id: `${r}-clean`, label: `Conferir que a main de ${LABEL[r]} está limpa`, argv: ['git', '--no-optional-locks', 'status', '--porcelain', '--branch'] })
const merge = (r: RepoKey): Cmd => ({ id: `${r}-merge`, label: 'Juntar a branch do trabalho na main local com "git merge --ff-only"', argv: ['git', 'merge', '--ff-only', '<branch>'] })
const ff = (r: RepoKey): Cmd => ({ id: `${r}-ff-check`, label: 'Conferir que o merge --ff-only é possível (sem juntar nada)', argv: ['git', 'merge-base', '--is-ancestor', 'main', '<branch>'] })
const origin = (r: RepoKey): Cmd => ({ id: `${r}-origin`, label: 'Conferir que a main local está igual à origin/main', argv: ['git', 'ls-remote', 'origin', 'refs/heads/main'] })
const tag: Cmd = { id: 'mastra-tag', label: 'Anotar a tag do Mastra que está no ar', argv: ssh("docker inspect --format '{{.Config.Image}}' mastra-prod") }
const reach: Cmd = { id: 'vps-ssh', label: `Conferir que o servidor ${MASTRA_HOST} está alcançável (SSH BatchMode)`, argv: ssh('true') }

const RECIPES: Record<'mastra' | 'skills' | 'app' | 'agents', Recipe> = {
  mastra: {
    id: 'mastra',
    label: 'Mastra',
    repo: 'mastra',
    target: `VPS ${MASTRA_HOST} · container mastra-prod`,
    steps: [clean('mastra'), merge('mastra'), tag, { id: 'mastra-deploy', label: 'Publicar o Mastra na VPS', argv: ['make', 'deploy-mastra'], prod: true }],
    rollback: [{ id: 'mastra-rollback', label: 'Voltar o Mastra para a tag anotada', argv: ['make', 'deploy-mastra-rollback', 'TAG=<tag>'], prod: true }],
    checks: [clean('mastra'), ff('mastra'), reach, tag],
  },
  skills: {
    id: 'skills',
    label: 'Skills',
    repo: 'mastra',
    target: `VPS ${MASTRA_HOST} · skills de produção`,
    steps: [clean('mastra'), merge('mastra'), { id: 'skills-sync', label: 'Sincronizar o repo com a VPS', argv: ['make', 'sync-vps'], prod: true }, { id: 'skills-seed', label: 'Publicar as skills no banco de produção', argv: ['make', 'seed-skills-prod'], prod: true }],
    checks: [clean('mastra'), ff('mastra'), reach, { id: 'skills-sync-check', label: 'Ver o que mudaria na VPS (rsync -n)', argv: ['make', 'sync-vps-check'] }],
  },
  app: {
    id: 'app',
    label: 'App',
    repo: 'app',
    target: 'GitHub Actions → Fly.io',
    note: 'O deploy no Fly.io é assíncrono (GitHub Actions): o log mostra o push, não o deploy.',
    steps: [clean('app'), origin('app'), merge('app'), { id: 'app-push', label: 'Enviar a main para o GitHub', argv: ['git', 'push', 'origin', 'main'], prod: true }],
    checks: [clean('app'), origin('app'), ff('app')],
  },
  agents: {
    id: 'agents',
    label: 'Agents',
    repo: 'agents',
    target: 'GitHub guilhermegregio/nxt-training-agents',
    note: `O push só chega ao GitHub. ${AGENTS_SYNC_NOTICE}`,
    steps: [clean('agents'), origin('agents'), merge('agents'), { id: 'agents-push', label: 'Enviar a main para o GitHub', argv: ['git', 'push', 'origin', 'main'], prod: true }],
    checks: [clean('agents'), origin('agents'), ff('agents')],
  },
}

const fillArgv = (argv: string[], branch: string, t?: string) => argv.map((a) => a.replaceAll('<branch>', branch).replaceAll('<tag>', t ?? '<tag anotada>'))
const stepView = (r: Recipe, c: Cmd, branch: string, t?: string): StepView => ({ key: `${r.id}:${c.id}`, recipe: r.id, id: c.id, label: c.label, argv: fillArgv(c.argv, branch, t), cwd: REPOS[r.repo].path, ...(c.prod ? { prod: true } : {}) })
const view = (r: Recipe, branch: string, t?: string): RecipeView => ({
  id: r.id,
  label: r.label,
  repo: r.repo,
  repoLabel: LABEL[r.repo],
  target: r.target,
  ...(r.note ? { note: r.note } : {}),
  hasRollback: !!r.rollback?.length,
  steps: r.steps.map((c) => stepView(r, c, branch, t)),
  ...(r.rollback ? { rollback: r.rollback.map((c) => stepView(r, c, branch, t)) } : {}),
})

/** Mock: Agents primeiro, Mastra para mudança no Mastra, Skills se o trabalho mexe em skill, o App depois. */
function mockRecipes(w: WorkDetail): Recipe[] {
  const repos = w.ship?.merges.map((m) => m.repo) ?? w.repos
  const out: Recipe[] = []
  if (repos.includes('agents')) out.push(RECIPES.agents)
  if (repos.includes('mastra')) {
    const skills = w.impact.some((i) => i.place === 'skill' && i.state === 'done')
    const mastra = w.impact.some((i) => i.place === 'mastra' && i.state === 'done') || !skills
    if (mastra) out.push(RECIPES.mastra)
    if (skills) out.push(mastra ? { ...RECIPES.skills, steps: RECIPES.skills.steps.slice(2) } : RECIPES.skills)
  }
  if (repos.includes('app')) out.push(RECIPES.app)
  return out
}

export const MOCK_TAG = '3f9c2a1-20261030T221500Z'

export function mockPlan(w: WorkDetail, names: Record<string, string>): PlanView {
  const recipes = mockRecipes(w)
  return {
    workId: w.id,
    product: w.product,
    productName: names[w.product] ?? w.product,
    branch: w.branch,
    step: w.step,
    ready: w.step === 6,
    enabled: true,
    enforced: true,
    recipes: recipes.map((r) => view(r, w.branch)),
    noRollback: recipes.filter((r) => !r.rollback?.length).map((r) => r.label),
    busy: null,
    last: null,
    lastPublish: null,
    ...(recipes.some((r) => r.repo === 'agents') ? { syncNotice: AGENTS_SYNC_NOTICE } : {}),
  }
}

export function mockDryRun(w: WorkDetail, plan: PlanView): DryRunView {
  const recipes = mockRecipes(w)
  const seen = new Set<string>()
  const checks: CheckResult[] = []
  for (const r of recipes)
    for (const c of r.checks) {
      const k = `${r.repo}|${c.argv.join(' ')}`
      if (seen.has(k)) continue
      seen.add(k)
      const out = c.id === 'mastra-tag' ? `mastra-prod:${MOCK_TAG}` : c.id.endsWith('-origin') ? '8d41e07c3a\trefs/heads/main' : c.id === 'skills-sync-check' ? '>f.st...... specs/nxt-lift-avancado-lesao.skill' : c.id.endsWith('-clean') ? '## main...origin/main' : ''
      checks.push({ ...stepView(r, c, plan.branch), ok: true, ...(c.id === 'mastra-tag' ? { value: MOCK_TAG } : {}), output: out, ms: 120 })
    }
  return { workId: plan.workId, productName: plan.productName, ok: true, recipes: plan.recipes, checks, noRollback: plan.noRollback, ...(recipes.some((r) => r.id === 'mastra') ? { tag: MOCK_TAG } : {}) }
}

/** Mock do log ao vivo (no real: SSE `/api/works/:id/publish/events`). */
export function mockLog(plan: PlanView, kind: 'publish' | 'rollback'): { at: number; e: Omit<LogEvent, 'seq' | 'at'> }[] {
  const out: { at: number; e: Omit<LogEvent, 'seq' | 'at'> }[] = []
  let t = 0
  const push = (dt: number, e: Omit<LogEvent, 'seq' | 'at'>) => out.push({ at: (t += dt), e })
  const order = kind === 'publish' ? plan.recipes : [...plan.recipes].reverse()
  push(100, { kind: 'start', text: kind === 'publish' ? `publicando ${plan.workId} (${plan.productName})` : `desfazendo a publicação de ${plan.workId}` })
  for (const r of order) {
    const steps = kind === 'publish' ? r.steps : (r.rollback ?? [])
    if (!steps.length) {
      push(150, { kind: 'warn', text: `⚠ ${r.label}: sem rollback — desfazer à mão` })
      continue
    }
    push(150, { kind: 'recipe', text: `── ${r.label} (${r.repoLabel}) → ${r.target}` })
    for (const s of steps) {
      const argv = s.argv.map((a) => a.replace('<tag anotada>', MOCK_TAG))
      push(250, { kind: 'cmd', text: `$ ${printable(argv)}`, step: s.key })
      if (s.id.endsWith('-merge')) push(300, { kind: 'out', text: 'Updating 3f9c2a1..8d41e07\nFast-forward\n', step: s.key })
      if (s.id === 'mastra-tag') push(300, { kind: 'out', text: `mastra-prod:${MOCK_TAG}\n`, step: s.key })
      if (s.id === 'mastra-deploy') push(900, { kind: 'out', text: '🔨 Build local…\n📦 Transferindo imagem…\nAguardando healthcheck do mastra-prod...\n✅ Deploy concluído. Tag: 8d41e07-20261031T101500Z\n', step: s.key })
      if (s.id === 'app-push') push(600, { kind: 'out', text: 'To github.com:guilhermegregio/nxt-app-workouts.git\n   3f9c2a1..8d41e07  main -> main\n', step: s.key })
      if (s.id === 'agents-push') push(600, { kind: 'out', text: 'To github.com:guilhermegregio/nxt-training-agents.git\n   5b21c0e..a93d4f2  main -> main\n', step: s.key })
      push(300, { kind: 'ok', text: `✓ ${s.label}${s.id === 'mastra-tag' ? `: ${MOCK_TAG}` : ''}`, step: s.key })
    }
  }
  push(300, { kind: 'end', text: kind === 'publish' ? `✓ ${plan.productName} está no ar — ${plan.workId} passou para "No ar"` : `↶ desfeito — ${plan.workId} volta para "Pronto p/ produção"` })
  return out
}
