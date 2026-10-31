import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import type { RepoKey, Roots } from '@agentic-os/nxt-domain'
import { createAccess, type AppAccess } from '../access/access.js'
import type { Role } from '../access/caps.js'
import { mount as mountWorks } from '../works/routes.js'
import type { WorksService } from '../works/service.js'
import type { WorkDetail, WorkRecord } from '../works/types.js'
import { AGENTS_SYNC_NOTICE, agentsRecipe, appRecipe, deployEnabled, mastraRecipe, mastraSshHost, mergeOnlyRecipe, realRecipes, REPO_ORDER, skillsRecipe, type Cmd, type Recipe } from './recipes.js'
import { mount } from './routes.js'
import { DeployService, type WorksPort } from './service.js'

// Testes SÓ com receitas falsas (`echo`, `node` com scripts de fixture e git nos repos
// descartáveis do sandbox em ~/code/.scratchpad). Nenhum teste executa comando real de
// produção: as receitas reais só têm o argv conferido.

const SCRATCH = join(homedir(), 'code', '.scratchpad')
mkdirSync(SCRATCH, { recursive: true })
const dirs: string[] = []
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const BRANCH = 'nxtag/w-001-teste'
const g = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@local', ...args], { cwd, encoding: 'utf8' })

/** Três repos git (main + branch do trabalho com 1 commit) e os scripts de fixture. */
function sandbox() {
  const dir = mkdtempSync(join(SCRATCH, 'nxtag-deploy-test-'))
  dirs.push(dir)
  const roots = {} as Roots
  for (const repo of ['app', 'mastra', 'agents'] as RepoKey[]) {
    const p = join(dir, repo)
    mkdirSync(p)
    g(p, 'init', '-q', '-b', 'main')
    writeFileSync(join(p, 'README.md'), `${repo}\n`)
    g(p, 'add', '.')
    g(p, 'commit', '-qm', 'base')
    g(p, 'checkout', '-qb', BRANCH)
    writeFileSync(join(p, 'mudanca.txt'), 'trabalho\n')
    g(p, 'add', '.')
    g(p, 'commit', '-qm', 'trabalho')
    g(p, 'checkout', '-q', 'main')
    roots[repo] = p
  }
  const fx = join(dir, 'fixtures')
  mkdirSync(fx)
  const append = join(fx, 'append.mjs')
  writeFileSync(append, "import { appendFileSync } from 'node:fs'\nappendFileSync(process.argv[2], process.argv.slice(3).join(' ') + '\\n')\n")
  const failing = join(fx, 'fail.mjs')
  writeFileSync(failing, "console.log('healthcheck falhou: 20 tentativas'); process.exit(1)\n")
  return { dir, roots, append, failing, log: join(dir, 'ordem.log') }
}

type Sb = ReturnType<typeof sandbox>

const head = (sb: Sb, repo: RepoKey) => g(sb.roots[repo], 'rev-parse', 'main').trim()

/** Receita falsa com o mesmo formato das reais: limpa → ff-only → tag (echo) → deploy (fixture). */
function fakeRecipe(sb: Sb, repo: RepoKey, o: { fail?: boolean; rollback?: boolean; slow?: boolean } = {}): Recipe {
  const real = repo === 'app' ? appRecipe() : mastraRecipe({ mastraSshHost: 'nao-usado' })
  const clean = real.steps.find((s) => s.id.endsWith('-clean'))!
  const merge = real.steps.find((s) => s.id.endsWith('-merge'))!
  const ff = real.dryRunChecks.find((s) => s.id.endsWith('-ff-check'))!
  const steps: Cmd[] = [
    clean,
    merge,
    { id: `${repo}-tag`, label: 'anotar a tag (falsa)', argv: ['echo', 'mastra-prod:abc123-20261031'], cwd: 'main', expect: { kind: 'capture', name: 'tag', pattern: '^mastra-prod:([A-Za-z0-9][A-Za-z0-9_.-]*)\\s*$' } },
    ...(o.slow ? [{ id: `${repo}-slow`, label: 'espera', argv: ['node', '-e', 'setTimeout(() => {}, 600)'], cwd: 'main' as const }] : []),
    o.fail
      ? { id: `${repo}-deploy`, label: 'publicar (falso, falha)', argv: ['node', sb.failing], cwd: 'main', prod: true }
      : { id: `${repo}-deploy`, label: 'publicar (falso)', argv: ['node', sb.append, sb.log, `deploy-${repo}`], cwd: 'main', prod: true },
    { id: `${repo}-after`, label: 'depois do deploy', argv: ['node', sb.append, sb.log, `depois-${repo}`], cwd: 'main' },
  ]
  return {
    id: `fake-${repo}`,
    label: `Falsa ${repo}`,
    repo,
    target: 'lugar nenhum',
    steps,
    ...(o.rollback === false ? {} : { rollback: [{ id: `${repo}-rb`, label: 'voltar (falso)', argv: ['node', sb.append, sb.log, `rollback-${repo}`, 'TAG=<tag>'], cwd: 'main' as const, prod: true }] }),
    dryRunChecks: [clean, ff, { id: `${repo}-echo`, label: 'servidor alcançável (falso)', argv: ['echo', 'ok'], cwd: 'main' }],
  }
}

/** Trabalhos em memória (só o que o Publicar usa). */
function fakeWorks(steps: Record<string, number>, repos: Record<string, RepoKey[]>) {
  const calls: string[] = []
  const port: WorksPort = {
    detail: async (id) => {
      if (!(id in steps)) throw Object.assign(new Error('não encontrado'), {})
      return { id, product: 'weight-training', step: steps[id] } as WorkDetail
    },
    get: async (id) => ({ id, branch: BRANCH, repos: repos[id], ship: { approvedAt: 'x', approvedBy: 'g', merges: repos[id].map((repo) => ({ repo, branch: BRANCH, commits: 1 })), deploySteps: [] } }) as unknown as WorkRecord,
    markPublished: async (id) => {
      calls.push(`published:${id}`)
      steps[id] = 7
    },
    unpublish: async (id) => {
      calls.push(`unpublished:${id}`)
      steps[id] = 6
    },
  }
  return { port, calls, steps }
}

interface Setup {
  sb: Sb
  app: Hono
  svc: DeployService
  access: AppAccess
  works: ReturnType<typeof fakeWorks>
  tokens: Record<Role, string>
  enabled: { on: boolean }
}

async function setup(o: { recipes: (sb: Sb) => Recipe[]; steps?: Record<string, number>; repos?: Record<string, RepoKey[]>; enabled?: boolean } = { recipes: (sb) => [fakeRecipe(sb, 'mastra')] }): Promise<Setup> {
  const sb = sandbox()
  const dataDir = join(sb.dir, 'data')
  const access = createAccess({ dataDir, loopbackRole: 'operador' })
  const enabled = { on: o.enabled ?? true }
  const works = fakeWorks(o.steps ?? { 'w-001': 6, 'w-002': 6, 'w-003': 4 }, o.repos ?? { 'w-001': ['mastra'], 'w-002': ['mastra'], 'w-003': ['mastra'] })
  const svc = new DeployService({ works: works.port, roots: sb.roots, recipes: async () => o.recipes(sb), enabled: () => enabled.on, dataDir, audit: (e) => void access.audit.log(e), changedFiles: async () => [] })
  const app = new Hono()
  access.install(app)
  mount(app, svc)
  const tokens = {} as Record<Role, string>
  for (const role of ['admin', 'operador', 'validador', 'leitura'] as Role[]) tokens[role] = (await access.store.create({ name: `${role} teste`, role })).token
  return { sb, app, svc, access, works, tokens, enabled }
}

/** Pedido "de fora" (Tailscale): com token, nunca loopback. */
const req = (s: Setup, method: string, path: string, role: Role | null, body?: unknown, ip = '100.64.0.9') =>
  s.app.request(
    path,
    { method, headers: { ...(role ? { 'x-nxtag-token': s.tokens[role] } : {}), 'content-type': 'application/json', 'user-agent': 'teste' }, ...(body ? { body: JSON.stringify(body) } : {}) },
    { incoming: { socket: { remoteAddress: ip } } },
  )

const PRODUCT = 'Musculação'

async function settle(s: Setup, id: string) {
  for (let i = 0; i < 200; i++) {
    const r = s.svc.runFor(id)
    if (r && r.state !== 'running') return r
    await new Promise((res) => setTimeout(res, 25))
  }
  throw new Error('run não terminou')
}

// --- receitas reais: só o argv, nunca executadas ---------------------------------------------

const argvs = (cmds: Cmd[] | undefined) => (cmds ?? []).map((c) => c.argv.join(' '))

test('receitas reais têm exatamente os argv do contrato (sem executar)', async () => {
  const o = { mastraSshHost: 'nxtapp-vps' }
  const m = mastraRecipe(o)
  assert.deepEqual(argvs(m.steps), [
    'git --no-optional-locks status --porcelain --branch',
    'git merge --ff-only <branch>',
    "ssh -o BatchMode=yes -o ConnectTimeout=10 nxtapp-vps docker inspect --format '{{.Config.Image}}' mastra-prod",
    'make deploy-mastra',
  ])
  assert.deepEqual(argvs(m.rollback), ['make deploy-mastra-rollback TAG=<tag>'])
  assert.deepEqual(argvs(m.dryRunChecks), [
    'git --no-optional-locks status --porcelain --branch',
    'git merge-base --is-ancestor main <branch>',
    'ssh -o BatchMode=yes -o ConnectTimeout=10 nxtapp-vps true',
    "ssh -o BatchMode=yes -o ConnectTimeout=10 nxtapp-vps docker inspect --format '{{.Config.Image}}' mastra-prod",
  ])

  const s = skillsRecipe(o)
  assert.deepEqual(argvs(s.steps), ['git --no-optional-locks status --porcelain --branch', 'git merge --ff-only <branch>', 'make sync-vps', 'make seed-skills-prod'])
  assert.equal(s.rollback, undefined)
  assert.ok(argvs(s.dryRunChecks).includes('make sync-vps-check'))

  const a = appRecipe()
  assert.deepEqual(argvs(a.steps), ['git --no-optional-locks status --porcelain --branch', 'git ls-remote origin refs/heads/main', 'git merge --ff-only <branch>', 'git push origin main'])
  assert.equal(a.rollback, undefined)
  assert.deepEqual(a.steps[1].expect, { kind: 'sameAs', argv: ['git', 'rev-parse', 'HEAD'] })
  assert.ok(!argvs([...a.steps, ...a.dryRunChecks]).some((x) => x.includes('fetch')), 'dry-run e receita do app não fazem git fetch')

  const ag = agentsRecipe()
  assert.deepEqual([ag.id, ag.label, ag.repo], ['agents', 'Agents', 'agents'])
  assert.deepEqual(argvs(ag.steps), ['git --no-optional-locks status --porcelain --branch', 'git ls-remote origin refs/heads/main', 'git merge --ff-only <branch>', 'git push origin main'])
  assert.deepEqual(ag.steps.map((c) => [c.id, !!c.prod]), [['agents-clean', false], ['agents-origin', false], ['agents-merge', false], ['agents-push', true]])
  assert.deepEqual(ag.steps[1].expect, { kind: 'sameAs', argv: ['git', 'rev-parse', 'HEAD'] })
  assert.equal(ag.rollback, undefined, 'a receita Agents não tem rollback')
  assert.deepEqual(argvs(ag.dryRunChecks), ['git --no-optional-locks status --porcelain --branch', 'git ls-remote origin refs/heads/main', 'git merge-base --is-ancestor main <branch>'])
  assert.ok(!argvs([...ag.steps, ...ag.dryRunChecks]).some((x) => x.includes('fetch')), 'dry-run e receita do Agents não fazem git fetch')
  assert.ok(ag.note?.includes(AGENTS_SYNC_NOTICE))
  assert.match(AGENTS_SYNC_NOTICE, /scripts\/package-skills\.sh → dist\/.*nxtapp-vps\/specs\/.*receita Skills/)

  assert.deepEqual(argvs(mergeOnlyRecipe('mastra').steps), ['git --no-optional-locks status --porcelain --branch', 'git merge --ff-only <branch>'])

  // escolha no nxtapp-vps pelo diff da branch e ordem Mastra/Skills antes do App
  const pick = async (files: string[], repos: RepoKey[] = ['app', 'mastra']) =>
    (await realRecipes(o)({ branch: BRANCH, repos, changedFiles: async () => files })).map((r) => r.id)
  assert.deepEqual(await pick(['apps/nxt-agents/src/x.ts']), ['mastra', 'app'])
  assert.deepEqual(await pick(['packages/nxt-lift-advanced-lesao-script/src/render.ts'], ['mastra']), ['mastra'])
  assert.deepEqual(await pick(['specs/nxt-lift-iniciante.skill'], ['mastra']), ['skills'])
  assert.deepEqual(await pick(['workflows/x.json'], ['mastra']), ['mastra-merge-only'])
  // trabalho só em nxt-training-agents ganha a receita Agents (não pergunta mais)
  assert.deepEqual(await pick([], ['agents']), ['agents'])
  // ordem: Agents → Mastra/Skills → App, qualquer que seja a ordem do `repos`
  assert.deepEqual(REPO_ORDER, ['agents', 'mastra', 'app'])
  assert.deepEqual(await pick(['apps/nxt-agents/a.ts', 'specs/a.skill'], ['app', 'mastra', 'agents']), ['agents', 'mastra', 'skills', 'app'])
  assert.deepEqual(await pick(['specs/a.skill'], ['mastra', 'agents']), ['agents', 'skills'])
  assert.deepEqual(await pick([], ['app', 'agents']), ['agents', 'app'])
  const both = await realRecipes(o)({ branch: BRANCH, repos: ['mastra'], changedFiles: async () => ['apps/nxt-agents/a.ts', 'specs/a.skill'] })
  assert.deepEqual(both.map((r) => r.id), ['mastra', 'skills'])
  assert.equal(both.flatMap((r) => argvs(r.steps)).filter((x) => x === 'git merge --ff-only <branch>').length, 1, 'merge uma vez só')

  // fora de qualquer receita
  const all = [m, s, a, ag, mergeOnlyRecipe('agents'), mergeOnlyRecipe('mastra')].flatMap((r) => [...argvs(r.steps), ...argvs(r.rollback), ...argvs(r.dryRunChecks)])
  for (const banned of ['supabase', 'sync-vps-env', 'n8n', 'deploy-workflow', 'make prod', 'update-prod', 'deploy.sh', 'fly '])
    assert.ok(!all.some((x) => x.includes(banned)), `${banned} não pode estar em receita`)
  for (const x of all.filter((y) => y.startsWith('ssh '))) assert.ok(x.includes('BatchMode=yes'), x)

  // desligado por padrão; host do Mastra do ambiente
  assert.equal(deployEnabled({}), false)
  assert.equal(deployEnabled({ NXTAG_DEPLOY: '0' }), false)
  assert.equal(deployEnabled({ NXTAG_DEPLOY: '1' }), true)
  assert.equal(mastraSshHost({}), 'nxtapp-vps')
  assert.equal(mastraSshHost({ MASTRA_SSH_HOST: 'outra-vps' }), 'outra-vps')
})

// --- capacidades e desligado ---------------------------------------------------------------------

test('publicar e desfazer: 403 sem deploy (operador, validador, leitura, loopback) e auditado como negado', async () => {
  const s = await setup()
  for (const role of ['operador', 'validador', 'leitura'] as Role[]) {
    const r = await req(s, 'POST', '/api/works/w-001/publish/run', role, { confirm: PRODUCT })
    assert.equal(r.status, 403, role)
    assert.equal((await r.json()).missing, 'deploy')
    assert.equal((await req(s, 'POST', '/api/works/w-001/publish/rollback', role)).status, 403)
  }
  // na própria máquina, sem token (= operador): também 403
  const local = await s.app.request('/api/works/w-001/publish/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: PRODUCT }) }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } })
  assert.equal(local.status, 403)
  assert.equal(s.svc.runFor('w-001'), undefined, 'nada rodou')
  assert.equal(head(s.sb, 'mastra'), g(s.sb.roots.mastra, 'rev-parse', 'main').trim())
  assert.ok(!existsSync(s.sb.log))
  const denied = s.access.audit.tail(50).filter((e) => !e.ok && e.action === 'POST /api/works/w-001/publish/run')
  assert.ok(denied.length >= 4)
  assert.ok(denied.every((e) => (e.detail as { missing?: string }).missing === 'deploy'))
  assert.ok(denied.some((e) => e.name === 'operador teste' && e.from?.ip === '100.64.0.9'))
})

test('desligado (sem NXTAG_DEPLOY=1): publicar, desfazer e dry-run respondem 403 com a explicação', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra')], enabled: false })
  for (const [path, role] of [
    ['/api/works/w-001/publish/run', 'admin'],
    ['/api/works/w-001/publish/rollback', 'admin'],
    ['/api/works/w-001/publish/dry-run', 'operador'],
  ] as const) {
    const r = await req(s, 'POST', path, role, { confirm: PRODUCT })
    assert.equal(r.status, 403, path)
    assert.equal((await r.json()).error, 'publicar está desligado neste servidor')
  }
  // a receita continua visível (para o roteiro por fora)
  const plan = await (await req(s, 'GET', '/api/works/w-001/publish/plan', 'leitura')).json()
  assert.equal(plan.enabled, false)
  assert.equal(plan.recipes.length, 1)
  assert.equal((await (await req(s, 'GET', '/api/deploy/status', 'leitura')).json()).enabled, false)
})

// --- receita e dry-run ---------------------------------------------------------------------------

test('receita visível com ver: por repo, na ordem, com hasRollback e o cwd da main', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra'), fakeRecipe(sb, 'app', { rollback: false })], repos: { 'w-001': ['app', 'mastra'] } })
  const r = await req(s, 'GET', '/api/works/w-001/publish/plan', 'leitura')
  assert.equal(r.status, 200)
  const plan = await r.json()
  assert.deepEqual(plan.recipes.map((x: { repo: string }) => x.repo), ['mastra', 'app'])
  assert.deepEqual(plan.recipes.map((x: { hasRollback: boolean }) => x.hasRollback), [true, false])
  assert.deepEqual(plan.noRollback, ['Falsa app'])
  assert.equal(plan.productName, PRODUCT)
  assert.equal(plan.ready, true)
  assert.equal(plan.recipes[0].steps[0].cwd, s.sb.roots.mastra)
  assert.deepEqual(plan.recipes[0].steps[1].argv, ['git', 'merge', '--ff-only', BRANCH])
  assert.deepEqual(plan.recipes[0].rollback[0].argv.at(-1), 'TAG=<tag anotada>')
})

test('plano: trabalho em nxt-training-agents traz o aviso de sincronização; sem agents, não', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'agents', { rollback: false })], repos: { 'w-001': ['agents'], 'w-002': ['mastra'], 'w-003': ['mastra'] } })
  const plan = await (await req(s, 'GET', '/api/works/w-001/publish/plan', 'leitura')).json()
  assert.deepEqual(plan.recipes.map((x: { repo: string }) => x.repo), ['agents'])
  assert.deepEqual(plan.noRollback, ['Falsa agents'])
  assert.equal(plan.syncNotice, AGENTS_SYNC_NOTICE)
  const m = await setup()
  const other = await (await req(m, 'GET', '/api/works/w-001/publish/plan', 'leitura')).json()
  assert.equal(other.syncNotice, undefined)
})

test('dry-run: operador 200, validador e leitura 403; não muda nenhum repo', async () => {
  const s = await setup()
  const before = { main: head(s.sb, 'mastra'), status: g(s.sb.roots.mastra, 'status', '--porcelain'), branch: g(s.sb.roots.mastra, 'branch', '--show-current') }
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/dry-run', 'validador')).status, 403)
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/dry-run', 'leitura')).status, 403)
  const r = await req(s, 'POST', '/api/works/w-001/publish/dry-run', 'operador')
  assert.equal(r.status, 200)
  const dry = await r.json()
  assert.equal(dry.ok, true)
  assert.deepEqual(dry.checks.map((c: { id: string; ok: boolean }) => [c.id, c.ok]), [['mastra-clean', true], ['mastra-ff-check', true], ['mastra-echo', true]])
  assert.deepEqual(dry.checks[1].argv, ['git', 'merge-base', '--is-ancestor', 'main', BRANCH])
  assert.equal(dry.checks[0].cwd, s.sb.roots.mastra)
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/dry-run', 'admin')).status, 200)
  assert.deepEqual({ main: head(s.sb, 'mastra'), status: g(s.sb.roots.mastra, 'status', '--porcelain'), branch: g(s.sb.roots.mastra, 'branch', '--show-current') }, before)
  assert.ok(!existsSync(s.sb.log), 'nenhum passo de produção rodou')

  // main suja: o dry-run aponta
  writeFileSync(join(s.sb.roots.mastra, 'sujo.txt'), 'x')
  const dirty = await (await req(s, 'POST', '/api/works/w-001/publish/dry-run', 'operador')).json()
  assert.equal(dirty.ok, false)
  assert.match(dirty.checks[0].why, /1 mudança/)
})

// --- pré-condições do executar -------------------------------------------------------------------

test('confirmação errada e trabalho fora de "Pronto p/ produção" são recusados sem rodar nada', async () => {
  const s = await setup()
  const wrong = await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: 'musculacao' })
  assert.equal(wrong.status, 400)
  assert.match((await wrong.json()).error, /digite exatamente o nome do produto \(Musculação\)/)
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', {})).status, 400)
  const early = await req(s, 'POST', '/api/works/w-003/publish/run', 'admin', { confirm: PRODUCT })
  assert.equal(early.status, 409)
  assert.match((await early.json()).error, /^valide primeiro/)
  assert.equal((await req(s, 'POST', '/api/works/w-003/publish/dry-run', 'operador')).status, 409)
  assert.equal(s.svc.runFor('w-001'), undefined)
  assert.equal(s.svc.runFor('w-003'), undefined)
  assert.ok(!existsSync(s.sb.log))
})

test('uma publicação por vez no servidor: a segunda é recusada até a primeira terminar', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra', { slow: true })] })
  const first = await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: PRODUCT })
  assert.equal(first.status, 202)
  const second = await req(s, 'POST', '/api/works/w-002/publish/run', 'admin', { confirm: PRODUCT })
  assert.equal(second.status, 409)
  assert.match((await second.json()).error, /outra publicação está em andamento \(w-001\)/)
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: PRODUCT })).status, 409)
  assert.equal((await (await req(s, 'GET', '/api/deploy/status', 'leitura')).json()).busy.workId, 'w-001')
  await settle(s, 'w-001')
  assert.equal(s.svc.status().busy, null)
})

// --- execução -----------------------------------------------------------------------------------

test('passo que falha para tudo: seguintes não rodam, fica em "Pronto p/ produção" e oferece rollback', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra', { fail: true }), fakeRecipe(sb, 'app')], repos: { 'w-001': ['mastra', 'app'] } })
  const appBefore = head(s.sb, 'app')
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: PRODUCT })).status, 202)
  const run = await settle(s, 'w-001')
  assert.equal(run.state, 'failed')
  assert.equal(run.failedStep, 'fake-mastra:mastra-deploy')
  const failed = run.steps.find((x) => x.key === run.failedStep)!
  assert.match(failed.output ?? '', /healthcheck falhou/)
  assert.ok(run.steps.filter((x) => x.recipe === 'fake-app').every((x) => x.state === 'skipped'))
  assert.equal(run.steps.find((x) => x.id === 'mastra-after')!.state, 'skipped')
  assert.ok(!existsSync(s.sb.log), 'nenhum passo depois do que falhou rodou')
  assert.equal(head(s.sb, 'app'), appBefore, 'o app nem foi mergeado')
  assert.deepEqual(s.works.calls, [], 'continua em "Pronto p/ produção"')
  assert.equal(s.works.steps['w-001'], 6)
  const plan = await (await req(s, 'GET', '/api/works/w-001/publish/plan', 'leitura')).json()
  assert.equal(plan.lastPublish.rollbackAvailable, true)
  assert.equal(plan.lastPublish.failedStep, 'fake-mastra:mastra-deploy')
  // o desfazer só roda o rollback do que chegou a rodar (o Mastra), com a tag anotada
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/rollback', 'admin')).status, 202)
  const rb = await settle(s, 'w-001')
  assert.equal(rb.kind, 'rollback')
  assert.equal(rb.state, 'done')
  assert.equal(readFileSync(s.sb.log, 'utf8'), 'rollback-mastra TAG=abc123-20261031\n')
  assert.deepEqual(s.works.calls, [], 'falhou antes de publicar: não muda de passo')
})

test('fluxo completo: publica (main avança por ff-only, vai para No ar, log ao vivo) e desfaz em ordem inversa', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra'), fakeRecipe(sb, 'app')], repos: { 'w-001': ['mastra', 'app'] } })
  const tip = g(s.sb.roots.mastra, 'rev-parse', BRANCH).trim()
  const started = await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: ` ${PRODUCT} ` })
  assert.equal(started.status, 202)
  const run = await settle(s, 'w-001')
  assert.equal(run.state, 'done')
  assert.ok(run.steps.every((x) => x.state === 'ok'))
  assert.equal(head(s.sb, 'mastra'), tip, 'main juntou a branch (fast-forward)')
  assert.equal(readFileSync(s.sb.log, 'utf8'), 'deploy-mastra\ndepois-mastra\ndeploy-app\ndepois-app\n', 'Mastra antes do App')
  assert.deepEqual(s.works.calls, ['published:w-001'])
  assert.equal(run.vars.tag, 'abc123-20261031')

  // log: comando, saída e ✓ por passo, e o resultado
  const sse = await (await req(s, 'GET', '/api/works/w-001/publish/events', 'leitura')).text()
  assert.match(sse, /event: run/)
  assert.match(sse, /\$ git merge --ff-only nxtag\/w-001-teste/)
  assert.match(sse, /✓ publicar \(falso\)/)
  assert.match(sse, /Musculação está no ar/)
  assert.match(sse, /event: done/)
  assert.equal((sse.match(/"kind":"ok"/g) ?? []).length, run.steps.length, 'um ✓ por passo')

  // desfazer: rollback de cada repo na ordem inversa e volta para "Pronto p/ produção"
  s.works.steps['w-001'] = 7
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/rollback', 'admin')).status, 202)
  const rb = await settle(s, 'w-001')
  assert.equal(rb.state, 'done')
  assert.equal(readFileSync(s.sb.log, 'utf8').split('\n').filter(Boolean).slice(-2).join('|'), 'rollback-app TAG=abc123-20261031|rollback-mastra TAG=abc123-20261031')
  assert.deepEqual(s.works.calls, ['published:w-001', 'unpublished:w-001'])
  // já desfeito: não desfaz de novo
  assert.equal((await req(s, 'POST', '/api/works/w-001/publish/rollback', 'admin')).status, 409)
})

test('receita sem rollback: o desfazer avisa que é manual', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'app', { rollback: false })], repos: { 'w-001': ['app'] } })
  const plan = await (await req(s, 'GET', '/api/works/w-001/publish/plan', 'admin')).json()
  assert.deepEqual(plan.noRollback, ['Falsa app'])
  await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: PRODUCT })
  await settle(s, 'w-001')
  const r = await req(s, 'POST', '/api/works/w-001/publish/rollback', 'admin')
  assert.equal(r.status, 409)
  assert.match((await r.json()).error, /sem rollback: desfazer é manual/)
})

test('auditoria: quem, de onde, o trabalho, cada passo com o resultado e o tempo total (inclusive falha e rollback)', async () => {
  const s = await setup({ recipes: (sb) => [fakeRecipe(sb, 'mastra', { fail: true })] })
  await req(s, 'POST', '/api/works/w-001/publish/run', 'admin', { confirm: PRODUCT }, '100.88.12.4')
  await settle(s, 'w-001')
  await req(s, 'POST', '/api/works/w-001/publish/rollback', 'admin', undefined, '100.88.12.4')
  await settle(s, 'w-001')
  const log = s.access.audit.tail(100)
  const steps = log.filter((e) => e.action === 'publicar: passo')
  assert.deepEqual(steps.map((e) => [(e.detail as { step: string }).step, e.ok]), [
    ['fake-mastra:mastra-clean', true],
    ['fake-mastra:mastra-merge', true],
    ['fake-mastra:mastra-tag', true],
    ['fake-mastra:mastra-deploy', false],
  ])
  assert.ok(steps.every((e) => e.name === 'admin teste' && e.role === 'admin' && e.from?.ip === '100.88.12.4' && e.target === 'w-001' && typeof (e.detail as { ms: number }).ms === 'number'))
  const end = log.find((e) => e.action === 'publicar')!
  assert.equal(end.ok, false)
  assert.equal((end.detail as { result: string }).result, 'falhou')
  assert.equal(typeof (end.detail as { totalMs: number }).totalMs, 'number')
  assert.equal((end.detail as { steps: unknown[] }).steps.length, 5)
  const undo = log.find((e) => e.action === 'desfazer (rollback)')!
  assert.equal(undo.ok, true)
  assert.equal(undo.name, 'admin teste')
  assert.ok(log.some((e) => e.action === 'desfazer: passo' && e.ok))
})

// --- "marcar como no ar" -------------------------------------------------------------------------

test('"marcar como no ar": 403 para quem não é admin; admin passa para a regra antiga', async () => {
  const s = await setup()
  const app = new Hono()
  s.access.install(app)
  let called = 0
  mountWorks(app, {
    publish: async () => {
      called++
      return { ok: true }
    },
  } as unknown as WorksService)
  const call = (role: Role) => app.request('/api/works/w-001/publish', { method: 'POST', headers: { 'x-nxtag-token': s.tokens[role] } }, { incoming: { socket: { remoteAddress: '100.64.0.9' } } })
  for (const role of ['operador', 'validador', 'leitura'] as Role[]) assert.equal((await call(role)).status, 403, role)
  assert.equal(called, 0)
  assert.equal((await call('admin')).status, 200)
  assert.equal(called, 1)
})
