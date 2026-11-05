// Contrato agentic-nxt-fluxo-do-trabalho, lado server: "Investigar só lendo", "Plano para
// aprovar" e as etapas (trava do guard, recusa do prepare, rotas do plano e o passo).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import type { Roots } from '@agentic-os/nxt-domain'
import { createAccess } from '../access/access.js'
import { checkTool, GUARD_PREFIX } from '../operator/guard.js'
import { messagesFromEvents } from '../operator/session.js'
import { planGateOf, planOf, progressOf, STAGE_LABELS, type ProgressInput } from './plan.js'
import { mount } from './routes.js'
import { needOf, WorksService } from './service.js'
import { WorkStore } from './store.js'
import type { WorkPlan, WorkRecord } from './types.js'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })

type Guard = (t: string, i: Record<string, unknown>) => string | null
type Created = { id: string; cwd: string; prompt?: string; systemPromptAppend?: string; guard?: Guard }

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'nxtag-plan-'))
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  for (const r of Object.values(roots)) {
    mkdirSync(r)
    sh(r, 'init', '-q')
    writeFileSync(join(r, 'README.md'), 'main\n')
    sh(r, 'add', '.')
    sh(r, 'commit', '-qm', 'init')
  }
  const data = join(root, 'data')
  const wtDir = join(root, 'worktrees')
  configureDevtools({ resolver: { list: async () => [] }, dataDir: data, cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: wtDir, maxProcs: 1, nxTimeoutMs: 1000 })

  const created: Created[] = []
  const events = new Map<string, UiEvent[]>()
  const live = new Map<string, unknown>()
  const sessions = {
    create(o: Omit<Created, 'id'>) {
      const id = `s${created.length + 1}`
      const ev: UiEvent[] = o.prompt ? [{ kind: 'user_text', text: o.prompt, seq: 1, ts: Date.now() } as UiEvent] : []
      events.set(id, ev)
      const s = {
        id,
        cwd: o.cwd,
        state: 'idle',
        model: 'fake',
        lastSeq: ev.length,
        send: async (text: string) => void ev.push({ kind: 'user_text', text, seq: ev.length + 1, ts: Date.now() } as UiEvent),
        subscribe: () => () => {},
        pendingPermissions: () => [],
        resolvePermission: () => false,
        interrupt: async () => {},
      }
      created.push({ id, ...o })
      live.set(id, s)
      return s
    },
    get: (id: string) => live.get(id),
    stored: () => undefined,
    revive: () => undefined,
    close: () => {},
  } as unknown as SessionManager

  const access = createAccess({ dataDir: data, envToken: 'legado-admin' })
  const store = new WorkStore(data)
  const svc = new WorksService({
    store,
    roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: {
      sessions,
      dataDir: data,
      roots,
      apiBase: 'http://127.0.0.1:4749',
      token: access.operatorToken,
      worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [],
      planGate: (id) => {
        const w = store.peek(id)
        return w && planGateOf(w)
      },
      knowledge: '# operador',
    },
    plans: async () => [],
    activity: async () => undefined,
    kbDev: async () => ({ ok: true, output: 'ok' }),
    readEvents: async (id) => events.get(id) ?? [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
  })
  const app = new Hono()
  access.install(app)
  mount(app, svc)
  const remote = { incoming: { socket: { remoteAddress: '100.64.0.9' } } }
  const call = (method: string, path: string, token: string, body?: unknown) =>
    app.request(path, { method, headers: { 'x-nxtag-token': token, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }, remote)
  const wtCount = () => (existsSync(wtDir) ? readdirSync(wtDir).length : 0)
  /** O último texto que o operador recebeu na conversa. */
  const lastSent = (id: string) => (events.get(store.peek(id)!.sessions.at(-1)!) ?? []).filter((e) => e.kind === 'user_text').at(-1) as { text: string } | undefined
  return { roots, data, store, svc, app, access, created, events, call, wtCount, lastSent }
}

const PLAN = {
  change: ['Quem marca dor no punho deixa de receber rosca inversa e remada com barra pronada.', 'No lugar, recebe halteres em pegada neutra.'],
  why: 'A pegada pronada com barra força o punho dobrado para trás.',
  repos: [{ repo: 'mastra', why: 'os scripts “com lesão” que escolhem os exercícios' }],
  files: [{ repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts', note: 'punho ativo tira barra pronada' }],
  test: ['Gerar os cenários com e sem dor no punho no ar × neste trabalho.'],
}

const ASK = 'Na musculação, quem marca dor no punho não deveria receber barra com pegada pronada.'

const denialText = (why: string, tool = 'Edit') => messagesFromEvents([{ kind: 'guard_denied', toolName: tool, message: why, seq: 1, ts: Date.now() } as UiEvent])[0]

// --- Funcionalidade: Investigar só lendo --------------------------------------------

// Cenário: "Trabalho novo começa investigando"
test('trabalho novo começa investigando: só leitura, nada alterado, arquivos lidos por repo nas mains', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  const sid = t.store.peek(id)!.sessions[0]
  const read = (file: string, seq: number) => ({ kind: 'sdk', seq, ts: Date.now(), msg: { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: file } }] } } }) as unknown as UiEvent
  t.events.get(sid)!.push(
    read(join(t.roots.agents, 'skills/nxt-lift-avancado-lesao/SKILL.md'), 2),
    read(join(t.roots.agents, 'skills/nxt-lift-avancado-lesao/references/limitacoes.md'), 3),
    read(join(t.roots.agents, 'skills/nxt-lift-avancado-lesao/SKILL.md'), 4),
    read(join(t.roots.mastra, 'packages/nxt-lift-advanced-lesao-script/src/injury-filter.ts'), 5),
  )
  const d = await t.svc.detail(id)
  assert.equal(d.progress.phase, 'investigando')
  assert.match(d.progress.headline, /investigando — só leitura/)
  assert.match(d.progress.headline, /Nada é alterado nesta etapa/)
  assert.equal(d.progress.stages[0].state, 'current')
  assert.deepEqual(d.progress.reads, [
    { repo: 'mastra', files: 1 },
    { repo: 'agents', files: 2 },
  ])
  // o operador sabe o fluxo: investigar, mandar o plano e parar
  assert.match(t.created[0].systemPromptAppend ?? '', /Investigue \*\*só lendo\*\*/)
  assert.match(t.created[0].systemPromptAppend ?? '', new RegExp(`/api/works/${id}/plan`))
})

// Cenário: "Antes do plano aprovado o guard nega toda escrita"
test('sem plano aprovado o guard nega editar, criar e apagar em qualquer repo ou worktree, e a conversa diz que falta o plano', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  const guard = t.created[0].guard!
  const attempts: [string, Record<string, unknown>][] = [
    ['Edit', { file_path: join(t.roots.agents, 'skills/x/SKILL.md') }],
    ['Write', { file_path: join(t.roots.mastra, 'novo.ts') }],
    ['Write', { file_path: join(t.data, 'works', id, 'rascunho.md') }],
    ['Bash', { command: `rm ${join(t.roots.app, 'README.md')}` }],
    ['Bash', { command: `echo x > ${join(t.data, 'works', id, 'nota.txt')}` }],
    ['Bash', { command: `cd ${t.roots.mastra} && git commit -am x` }],
  ]
  for (const [tool, input] of attempts) {
    const why = guard(tool, input)
    assert.ok(why?.startsWith(GUARD_PREFIX), `${tool} ${JSON.stringify(input)} → ${why}`)
    assert.match(why!, /falta o plano aprovado/)
    const msg = denialText(why!, tool)
    assert.equal(msg.role, 'guard')
    assert.match(msg.text, /falta o plano aprovado/)
  }
  // ler continua livre
  assert.equal(guard('Bash', { command: `cat ${join(t.roots.agents, 'README.md')}` }), null)
  assert.equal(guard('Read', { file_path: join(t.roots.agents, 'README.md') }), null)
})

// Cenário: "Antes do plano aprovado o app recusa preparar worktree"
test('sem plano aprovado o app recusa preparar ("aprove o plano primeiro") e nenhum worktree é criado', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await assert.rejects(t.svc.prepare(id, ['mastra']), (e: Error & { status?: number }) => e.status === 409 && /aprove o plano primeiro/.test(e.message))
  // pela API: o assistente (token do operador) e a pessoa
  const { token: pessoa } = await t.access.store.create({ name: 'Pessoa', role: 'operador' })
  for (const token of [t.access.operatorToken, pessoa]) {
    const r = await t.call('POST', `/api/works/${id}/prepare`, token, { repos: ['mastra'] })
    assert.equal(r.status, 409)
    assert.match(((await r.json()) as { error: string }).error, /aprove o plano primeiro/)
  }
  // plano mandado mas não decidido: continua recusando
  await t.svc.sendPlan(id, PLAN)
  await assert.rejects(t.svc.prepare(id, ['mastra']), /aprove o plano primeiro/)
  assert.equal(t.wtCount(), 0, 'nenhum worktree criado')
  assert.deepEqual(t.store.peek(id)!.worktrees, [])
})

// Cenário: "O cabeçalho não mostra o que ainda não existe"
test('trabalho investigando: sem worktree e sem plano no detalhe', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  const d = await t.svc.detail(id)
  assert.deepEqual(d.worktrees, [])
  assert.equal(d.workPlan.status, 'none')
  assert.equal(d.progress.stages[1].state, 'todo')
})

// --- Funcionalidade: Plano para aprovar --------------------------------------------

// Cenário: "O plano aparece no topo com as cinco partes"
test('plano mandado: as cinco partes no detalhe e o aviso de que nada muda antes do aceite; plano incompleto é recusado', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  for (const bad of [{ ...PLAN, change: [] }, { ...PLAN, why: '' }, { ...PLAN, repos: [] }, { ...PLAN, test: [] }, { ...PLAN, repos: ['vps'] }, { ...PLAN, files: [{ repo: 'agents', path: 'x.md', note: '' }] }]) {
    const r = await t.call('POST', `/api/works/${id}/plan`, t.access.operatorToken, bad)
    assert.equal(r.status, 400, JSON.stringify(bad))
    assert.match(((await r.json()) as { error: string }).error, /^plano recusado: /)
  }
  const r = await t.call('POST', `/api/works/${id}/plan`, t.access.operatorToken, PLAN)
  assert.equal(r.status, 200, await r.clone().text())
  const d = await t.svc.detail(id)
  const p = d.workPlan
  assert.equal(p.status, 'proposed')
  assert.deepEqual(p.change, PLAN.change)
  assert.equal(p.why, PLAN.why)
  assert.deepEqual(p.repos, ['mastra'])
  assert.equal(p.repoWhy?.mastra, PLAN.repos[0].why)
  assert.deepEqual(p.files, PLAN.files)
  assert.deepEqual(p.test, PLAN.test)
  assert.ok(p.proposedAt)
  assert.equal(d.progress.phase, 'plano')
  assert.match(d.progress.stages[1].text, /nada é alterado antes do seu aceite/)
  assert.match(d.progress.headline, /Nada é alterado antes do seu aceite/)
})

// Cenário: "O assistente fica parado esperando você"
test('plano enviado e não decidido: "esperando você", a conversa avisa e nenhuma escrita passa', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.svc.sendPlan(id, PLAN)
  const d = await t.svc.detail(id)
  assert.equal(d.status, 'waiting-human')
  assert.match(needOf(d) ?? '', /^Plano pronto para você aprovar/)
  assert.match(d.progress.headline, /o assistente está parado esperando você/)
  // a sessão nova (ou revivida) recebe no contexto que é para esperar
  const s = t.created.at(-1)!
  assert.match(s.guard!('Write', { file_path: join(t.roots.mastra, 'a.ts') }) ?? '', /falta o plano aprovado/)
  const { systemPromptFor } = await import('../operator/session.js')
  assert.match(systemPromptFor(t.store.peek(id)!, { apiBase: 'x', roots: t.roots, knowledge: '' }), /O plano já foi mandado: \*\*espere\*\*/)
})

// Cenário: "Pedir ajuste"
test('pedir ajuste: o texto vai ao assistente, o card mostra "ajuste pedido", a escrita segue travada e o plano novo volta a esperar', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.svc.sendPlan(id, PLAN)
  const { token: pessoa } = await t.access.store.create({ name: 'Pessoa', role: 'operador' })
  const r = await t.call('POST', `/api/works/${id}/plan/revise`, pessoa, { text: 'inclua também o intermediário com lesão' })
  assert.equal(r.status, 200, await r.clone().text())
  const d = (await r.json()) as Awaited<ReturnType<WorksService['detail']>>
  assert.equal(d.workPlan.status, 'revising')
  assert.equal(d.workPlan.revisions.at(-1)?.text, 'inclua também o intermediário com lesão')
  assert.match(d.progress.stages[1].text, /ajuste pedido/)
  assert.match(t.lastSent(id)?.text ?? '', /inclua também o intermediário com lesão/)
  assert.match(t.created.at(-1)!.guard!('Edit', { file_path: join(t.roots.mastra, 'a.ts') }) ?? '', /falta o plano aprovado/)
  await assert.rejects(t.svc.prepare(id, ['mastra']), /aprove o plano primeiro/)
  assert.equal((await t.call('POST', `/api/works/${id}/plan/approve`, pessoa)).status, 409, 'não aprova enquanto espera o plano novo')
  // o assistente manda o plano novo: volta a esperar você
  await t.svc.sendPlan(id, { ...PLAN, change: [...PLAN.change, 'Vale também para o intermediário com lesão.'] })
  const again = await t.svc.detail(id)
  assert.equal(again.workPlan.status, 'proposed')
  assert.equal(again.status, 'waiting-human')
  assert.equal(again.workPlan.revisions.length, 1, 'o ajuste pedido fica no histórico')
  assert.equal((await t.call('POST', `/api/works/${id}/plan/revise`, pessoa, { text: '  ' })).status, 400)
})

// Cenário: "Aprovar libera a escrita"
test('aprovar: registrado por você com data e hora, libera preparar e escrever nos repos do plano, e o assistente segue sozinho', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.svc.sendPlan(id, PLAN)
  const { token: pessoa } = await t.access.store.create({ name: 'Pessoa', role: 'operador' })
  const before = Date.now()
  const r = await t.call('POST', `/api/works/${id}/plan/approve`, pessoa)
  assert.equal(r.status, 200, await r.clone().text())
  const d = (await r.json()) as Awaited<ReturnType<WorksService['detail']>>
  assert.equal(d.workPlan.status, 'accepted')
  assert.equal(d.workPlan.approvedBy, 'Pessoa')
  assert.ok(Date.parse(d.workPlan.approvedAt!) >= before - 1000)
  assert.equal(d.progress.stages[1].text, 'aprovado por você')
  assert.equal(d.progress.stages[1].at, d.workPlan.approvedAt)
  assert.match(d.progress.stages[2].text, /criando os worktrees dos repos do plano/)
  // o assistente recebe a aprovação na conversa (ninguém precisa mandar outra mensagem)
  assert.match(t.lastSent(id)?.text ?? '', /A pessoa aprovou o plano/)
  assert.match(t.lastSent(id)?.text ?? '', /\/prepare repos:='\["mastra"\]'/)
  assert.equal((await t.call('POST', `/api/works/${id}/plan/approve`, pessoa)).status, 409, 'aprovar de novo')
  assert.equal((await t.call('POST', `/api/works/${id}/plan`, t.access.operatorToken, PLAN)).status, 409, 'plano aprovado não muda')

  const prep = await t.call('POST', `/api/works/${id}/prepare`, t.access.operatorToken, { repos: ['mastra'] })
  assert.equal(prep.status, 200, await prep.clone().text())
  const wt = ((await prep.json()) as { worktrees: { repo: string; path: string }[] }).worktrees[0].path
  const guard = t.created.at(-1)!.guard!
  assert.equal(guard('Edit', { file_path: join(wt, 'packages/x/src/injury-filter.ts') }), null)
  assert.equal(guard('Bash', { command: `echo x >> ${join(wt, 'a.ts')}` }), null)
  // a main continua só leitura
  assert.match(guard('Edit', { file_path: join(t.roots.mastra, 'a.ts') }) ?? '', /fora dos worktrees/)
})

// Cenário: "Sem a capacidade de operar não se aprova"
test('sem trabalhos:operar lê o plano mas não aprova nem pede ajuste (403 com o motivo); o assistente também não', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.svc.sendPlan(id, PLAN)
  const { token: leitura } = await t.access.store.create({ name: 'Leitura', role: 'leitura' })
  const got = await t.call('GET', `/api/works/${id}`, leitura)
  assert.equal(got.status, 200)
  assert.deepEqual(((await got.json()) as { workPlan: WorkPlan }).workPlan.change, PLAN.change)
  for (const path of ['approve', 'revise']) {
    const r = await t.call('POST', `/api/works/${id}/plan/${path}`, leitura, { text: 'x' })
    assert.equal(r.status, 403)
    assert.equal(((await r.json()) as { missing: string }).missing, 'trabalhos:operar')
  }
  // o token do assistente tem trabalhos:operar, mas quem decide é a pessoa
  for (const path of ['approve', 'revise']) {
    const r = await t.call('POST', `/api/works/${id}/plan/${path}`, t.access.operatorToken, { text: 'x' })
    assert.equal(r.status, 403)
    assert.match(((await r.json()) as { error: string }).error, /é a pessoa/)
  }
  assert.equal(planOf(t.store.peek(id)!).status, 'proposed')
})

// Cenário: "Escrita fora dos repos do plano continua negada"
test('plano aprovado só com nxtapp-vps: escrever num worktree de nxt-training-agents é negado ("não está no plano aprovado")', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.svc.sendPlan(id, PLAN)
  await t.svc.approvePlan(id)
  // o app não prepara repo fora do plano
  await assert.rejects(t.svc.prepare(id, ['mastra', 'agents']), /agents não está no plano aprovado/)
  assert.equal(t.wtCount(), 0)
  // trabalho antigo que já tinha um worktree no agents: o guard nega lá
  await t.svc.prepare(id, ['mastra'])
  const agentsWt = join(t.data, 'old-agents-wt')
  mkdirSync(agentsWt)
  await t.store.update(id, (w) => ({ ...w, worktrees: [...w.worktrees, { repo: 'agents', path: agentsWt }] }))
  const guard = t.created.at(-1)!.guard!
  for (const [tool, input] of [
    ['Edit', { file_path: join(agentsWt, 'skills/x/SKILL.md') }],
    ['Bash', { command: `echo x > ${join(agentsWt, 'a.md')}` }],
  ] as const) {
    const why = guard(tool, input)
    assert.match(why ?? '', /o repo agents não está no plano aprovado/, `${tool} → ${why}`)
  }
})

// Cenário: "Trabalho de regras e produto novo usam o mesmo cartão"
test('regras com anexos e produto novo: o plano vem da proposta (itens, origem, perguntas) e das regras aceitas', () => {
  const base: WorkRecord = { id: 'w-1', title: 't', product: 'weight-training', ask: 'mudar o tier', kind: 'regras', repos: [], branch: 'b', kbPlan: { vault: 'nxt', slug: 's' }, worktrees: [], sessions: [], runs: [], createdAt: 'x', updatedAt: 'x' }
  const rules = { generator: 'nxt-lift-iniciante-lesao', changes: [], mode: 'mudar' as const, hasSource: false }
  const item = { change: { kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' } as never, from: 'planilha.xlsx', summary: '“Afundo BW”: tier B → A' }
  const waiting = planOf({ ...base, rules, proposal: { status: 'waiting', items: [], questions: [], revisions: [] } })
  assert.equal(waiting.status, 'none')
  assert.equal(waiting.origin, 'proposal')
  const proposed = planOf({ ...base, rules, proposal: { status: 'proposed', items: [item], questions: ['semana 4: 3 ou 4 séries?'], at: '2026-11-05T10:00:00Z', revisions: [] } })
  assert.equal(proposed.status, 'proposed')
  assert.deepEqual(proposed.change, ['“Afundo BW”: tier B → A'])
  assert.deepEqual(proposed.questions, ['semana 4: 3 ou 4 séries?'])
  const accepted = planOf({ ...base, rules: { ...rules, changes: [item.change] }, proposal: { status: 'accepted', items: [item], questions: [], at: 'x', acceptedAt: '2026-11-05T10:05:00Z', acceptedBy: 'Pessoa', revisions: [] } })
  assert.equal(accepted.status, 'accepted')
  assert.equal(accepted.approvedBy, 'Pessoa')
  assert.ok(accepted.repos.includes('agents') && accepted.repos.includes('mastra'), JSON.stringify(accepted.repos))

  const np = planOf({ ...base, kind: 'novo-produto', newProduct: { text: 'produto novo de mobilidade', name: 'Mobilidade', slug: 'mobilidade', gaps: [], acceptedAt: '2026-11-05T11:00:00Z' } })
  assert.equal(np.status, 'accepted')
  assert.equal(np.origin, 'new-product')
  assert.deepEqual(np.repos, ['app', 'mastra', 'agents'])
  // rascunho de produto novo ainda não tem plano aceito
  assert.equal(planOf({ ...base, kind: 'novo-produto', draft: true, newProduct: { text: 'x', gaps: [] } }).status, 'none')
})

// --- Alterações visíveis no topo (regressão) e trabalho antigo -------------------------

// Cenários: "Regressão — topo nunca pede aprovação com arquivos já alterados" e "Trabalho antigo com alterações e sem plano aprovado"
test('trabalho antigo com arquivos alterados e sem plano: o topo diz que falta o plano junto com o que já mudou; nada novo é escrito', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  // criado antes deste fluxo: worktree já existe (gravado no works.json), sem `plan`
  const wt = join(t.data, 'old-wt')
  sh(t.roots.mastra, 'worktree', 'add', '-q', '-b', 'nxtag/old', wt)
  writeFileSync(join(wt, 'README.md'), 'mudou\n')
  writeFileSync(join(wt, 'novo.ts'), 'x\n')
  await t.store.update(id, (w) => ({ ...w, worktrees: [{ repo: 'mastra', path: wt }], repos: ['mastra'] }))
  const d = await t.svc.detail(id)
  assert.equal(d.workPlan.status, 'none')
  assert.equal(d.worktrees.length, 1)
  assert.equal(d.progress.current, 2, 'a etapa atual é Plano')
  assert.doesNotMatch(d.progress.stages[1].text, /nada é alterado|nada foi alterado/)
  assert.match(d.progress.stages[1].text, /falta o plano aprovado/)
  assert.match(d.progress.headline, /falta o plano aprovado/)
  assert.match(d.progress.headline, /1 worktree criado · 2 arquivos alterados/)
  // a trava vale no trabalho antigo: o guard nega no próprio worktree dele e o prepare recusa
  const { startOperator } = await import('../operator/session.js')
  const s = startOperator(t.store.peek(id)!, t.svc.d.operator)
  const guard = t.created.find((c) => c.id === s.id)!.guard!
  assert.match(guard('Edit', { file_path: join(wt, 'README.md') }) ?? '', /falta o plano aprovado/)
  assert.match(guard('Bash', { command: `cd ${wt} && git commit -am x` }) ?? '', /falta o plano aprovado/)
  await assert.rejects(t.svc.prepare(id, ['mastra']), /aprove o plano primeiro/)
  // aprovando um plano, a escrita volta no worktree do repo do plano
  await t.svc.sendPlan(id, PLAN)
  await t.svc.approvePlan(id)
  assert.equal(guard('Edit', { file_path: join(wt, 'README.md') }), null)
})

// --- Funcionalidade: Etapas que só mostram o que existe ------------------------------

const P = (status: WorkPlan['status'], extra: Partial<WorkPlan> = {}): WorkPlan => ({ status, origin: 'plan', change: ['x'], why: 'y', repos: ['mastra'], files: [], test: ['z'], revisions: [], ...extra })
const prog = (i: Partial<ProgressInput>) => progressOf({ plan: P('none'), worktrees: 0, changedFiles: 0, readyClosed: false, test: { tested: false }, reads: [], ...i })

// Cenário: "As etapas do trabalho"
test('as 7 etapas, na ordem', () => {
  assert.deepEqual([...STAGE_LABELS], ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar'])
  assert.deepEqual(
    prog({}).stages.map((s) => s.label),
    [...STAGE_LABELS],
  )
})

// Cenário: "Etapa feita diz o fato"
test('etapa feita diz o fato: "aprovado por você" com quando e "2 worktrees criados · 5 arquivos alterados"', () => {
  const r = prog({ plan: P('accepted', { approvedAt: '2026-11-05T10:00:00Z', approvedBy: 'Pessoa' }), worktrees: 2, changedFiles: 5 })
  assert.equal(r.stages[1].state, 'done')
  assert.equal(r.stages[1].text, 'aprovado por você')
  assert.equal(r.stages[1].at, '2026-11-05T10:00:00Z')
  assert.equal(r.stages[2].state, 'done')
  assert.equal(r.stages[2].text, '2 worktrees criados · 5 arquivos alterados')
  assert.equal(prog({ plan: P('accepted'), worktrees: 1, changedFiles: 1 }).stages[2].text, '1 worktree criado · 1 arquivo alterado')
})

// Cenário: "Etapa futura diz só o que o app cobra"
test('etapa futura diz só o que o app cobra', () => {
  for (const status of ['none', 'proposed', 'revising'] as const) {
    const s = prog({ plan: P(status) }).stages
    assert.equal(s[2].text, 'travado até você aprovar o plano')
    assert.match(s[3].text, /cobra um teste seu depois da última alteração/)
    assert.match(s[4].text, /abre quando o "Pronto para validar" fechar/)
    assert.match(s[5].text, /vem depois da sua validação/)
    assert.match(s[6].text, /vem depois que você mergeia e publica/)
    for (const x of s.slice(2)) assert.equal(x.state, 'todo')
  }
})

// Cenário: "A etapa atual é uma só"
test('a etapa atual é uma só: a primeira que não está feita', () => {
  const cases: Partial<ProgressInput>[] = [
    {},
    { plan: P('proposed') },
    { plan: P('accepted') },
    { plan: P('accepted'), worktrees: 2 },
    { plan: P('accepted'), worktrees: 2, changedFiles: 3 },
    { plan: P('accepted'), worktrees: 2, changedFiles: 3, readyClosed: true },
    { plan: P('accepted'), worktrees: 2, changedFiles: 3, readyClosed: true, ship: { approvedAt: 'a', approvedBy: 'Pessoa' } },
    { plan: P('none'), worktrees: 1, changedFiles: 4 },
  ]
  const expected = [1, 2, 3, 3, 4, 5, 6, 2]
  cases.forEach((c, k) => {
    const r = prog(c)
    const cur = r.stages.filter((s) => s.state === 'current')
    assert.equal(cur.length, 1, JSON.stringify(c))
    const first = r.stages.findIndex((s) => s.state !== 'done')
    assert.equal(r.stages.indexOf(cur[0]), first)
    assert.equal(r.current, expected[k], JSON.stringify(c))
  })
  const published = prog({ plan: P('accepted'), worktrees: 1, changedFiles: 1, readyClosed: true, ship: { approvedAt: 'a', approvedBy: 'P' }, publishedAt: 'b' })
  assert.equal(published.stages.filter((s) => s.state === 'current').length, 0)
  assert.equal(published.current, 7)
})

// guard sem a opção de plano: comportamento de antes (só deploy e mains)
test('guard sem trava de plano segue como antes', () => {
  const opts = { cwd: '/tmp/x', writableRoots: () => [], protectedRoots: () => ['/repo-main'] }
  assert.equal(checkTool('Bash', { command: 'echo x > /tmp/x/a' }, opts), null)
  assert.match(checkTool('Edit', { file_path: '/tmp/x/a' }, opts) ?? '', /ainda não tem worktree/)
})

// Cenário: "Trabalho de regras e produto novo usam o mesmo cartão" — os mesmos botões, a mesma capacidade de antes
test('aprovar o plano de um trabalho de regras com anexos é aceitar a proposta e continua exigindo regras:editar', async () => {
  const t = setup()
  const { id } = await t.svc.ask({ text: ASK })
  await t.store.update(id, (w) => ({ ...w, kind: 'regras', rules: { generator: 'nxt-lift-iniciante-lesao', changes: [], mode: 'mudar', hasSource: false }, proposal: { status: 'proposed', items: [], questions: [], revisions: [] } }))
  const { token: semRegras } = await t.access.store.create({ name: 'Op', capabilities: ['ver', 'trabalhos:operar'] })
  const r = await t.call('POST', `/api/works/${id}/plan/approve`, semRegras)
  assert.equal(r.status, 403)
  assert.equal(((await r.json()) as { missing: string }).missing, 'regras:editar')
  // o operador não manda "plano" num trabalho de proposta: manda a proposta
  assert.equal((await t.call('POST', `/api/works/${id}/plan`, t.access.operatorToken, PLAN)).status, 409)
  // pedir ajuste pelo botão do plano vira o pedido de correção da proposta
  const rev = await t.call('POST', `/api/works/${id}/plan/revise`, semRegras, { text: 'a semana 4 é 3 séries' })
  assert.equal(rev.status, 200, await rev.clone().text())
  assert.equal(t.store.peek(id)!.proposal!.status, 'revising')
  assert.equal(planOf(t.store.peek(id)!).revisions.at(-1)?.text, 'a semana 4 é 3 séries')
})
