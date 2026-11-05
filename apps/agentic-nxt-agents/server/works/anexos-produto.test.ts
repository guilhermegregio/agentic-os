// Anexos no pedido, proposta de regras e produto novo ponta a ponta numa sandbox em
// ~/code/.scratchpad: repos git das fixtures de regras (iniciante-lesão, com fonte única),
// as features Anexos, Trabalhos e Regras reais, acesso por token e um operador fake que
// só guarda os prompts e as mensagens. Prova: anexos ficam na pasta do trabalho (nunca
// num repo), nada vai ao worktree antes do aceite, o aceite vira o change-set, o produto
// novo nasce de prompt ou de anexos e vira `novo-produto` com worktrees nos 3 repos, e
// as capacidades `anexos:enviar`/`produtos:criar`/`regras:editar` travam no servidor.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager, UiEvent } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import { ProductRulesSchema, rulesFromScript, type Roots } from '@agentic-os/nxt-domain'
// gerador de xlsx de teste do nxt-domain (não é exportado pelo pacote: só para testes)
// eslint-disable-next-line @nx/enforce-module-boundaries
import { buildXlsx, sheetXml } from '../../../../packages/nxt-domain/src/attachments/test-zip.js'
import { createAccess } from '../access/access.js'
import { register as registerAttachments } from '../attachments/routes.js'
import type { AppContext } from '../boot/context.js'
import { register as registerRules } from '../rules/routes.js'
import type { RulesView } from '../rules/types.js'
import { mount } from './routes.js'
import { WorksService, type PlanLike } from './service.js'
import { WorkStore } from './store.js'
import type { DraftView, Proposal, WorkDetail } from './types.js'

const RFX = fileURLToPath(new URL('../../../../packages/nxt-domain/src/rules/__fixtures__/', import.meta.url))
const GEN = 'nxt-lift-iniciante-lesao'
const SCRATCH = join(homedir(), 'code', '.scratchpad')
const sandboxes: string[] = []
after(() => sandboxes.forEach((d) => rmSync(d, { recursive: true, force: true })))

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })
const CATALOG = [
  { name_canonical: 'Leg Press 45°', name_slug: 'leg-press-45', video_url: 'https://v/lp', group: 'QUAD' },
  { name_canonical: 'Supino Vertical Máquina', name_slug: 'supino-vertical-maquina', video_url: 'https://v/sv', group: 'PEITO' },
  { name_canonical: 'Afundo BW', name_slug: 'afundo-bw', video_url: 'https://v/af', group: 'QUAD' },
  { name_canonical: 'Leg Press Unilateral', name_slug: 'leg-press-unilateral', video_url: 'https://v/lpu', group: 'QUAD' },
]

const enc = (s: string) => new TextEncoder().encode(s)
const XLSX = buildXlsx({
  shared: ['Exercício', 'Tier'],
  sheets: [{ name: 'TIER LIST', xml: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Afundo BW</t></is></c><c r="B2" t="inlineStr"><is><t>A</t></is></c></row>') }],
})
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3])
const PDF = enc('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')

async function sandbox() {
  mkdirSync(SCRATCH, { recursive: true })
  const root = mkdtempSync(join(SCRATCH, 'nxtag-t07-'))
  sandboxes.push(root)
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  cpSync(join(RFX, 'agents'), roots.agents, { recursive: true })
  cpSync(join(RFX, 'mastra'), roots.mastra, { recursive: true })
  mkdirSync(roots.app)
  writeFileSync(join(roots.app, 'README.md'), 'app\n')
  mkdirSync(join(roots.mastra, 'apps/nxt-agents/src/lib'), { recursive: true })
  writeFileSync(join(roots.mastra, 'apps/nxt-agents/src/lib/exercise-catalog.ts'), `export const EXERCISE_CATALOG = ${JSON.stringify(CATALOG, null, 2)};\n`)
  rmSync(join(roots.agents, `skills/${GEN}/references`), { recursive: true })
  writeFileSync(join(roots.agents, `skills/${GEN}/rules.json`), JSON.stringify({ ...(await rulesFromScript(roots, GEN)), origin: 'fonte-unica' }, null, 2))
  for (const r of Object.values(roots)) {
    sh(r, 'init', '-q')
    sh(r, 'add', '-A')
    sh(r, 'commit', '-qm', 'main')
  }
  configureDevtools({ resolver: { list: async () => [] }, dataDir: join(root, 'devtools'), cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: join(root, 'worktrees'), maxProcs: 1, nxTimeoutMs: 1000 })
  return { root, roots, data: join(root, 'data') }
}

type Created = { id: string; cwd: string; prompt?: string; additionalDirectories?: string[] }

/** Operador fake: guarda o prompt e as mensagens de cada sessão. */
function fakeSessions() {
  const created: Created[] = []
  const sent: { id: string; text: string }[] = []
  const events = new Map<string, UiEvent[]>()
  const live = new Map<string, unknown>()
  const closed = new Set<string>()
  const mgr = {
    create(o: Omit<Created, 'id'>) {
      const id = `s${created.length + 1}`
      events.set(id, o.prompt ? [{ kind: 'user_text', text: o.prompt, seq: 1, ts: Date.now() }] : [])
      const s = { id, cwd: o.cwd, state: 'idle', model: 'fake', lastSeq: 1, send: async (text: string) => void sent.push({ id, text }), subscribe: () => () => {}, pendingPermissions: () => [], resolvePermission: () => false, interrupt: async () => {} }
      created.push({ id, ...o })
      live.set(id, s)
      return s
    },
    get: (id: string) => (closed.has(id) ? undefined : live.get(id)),
    stored: () => undefined,
    revive: () => undefined,
    close: (id: string) => closed.add(id),
  }
  return { mgr: mgr as unknown as SessionManager, created, sent, events }
}

const NET = { incoming: { socket: { remoteAddress: '100.64.0.9' } } }


/** O operador manda o plano e a pessoa aprova (sem isso o app não prepara nem deixa escrever). */
async function approvePlan(svc: WorksService, id: string, repos: ('app' | 'mastra' | 'agents')[]) {
  await svc.sendPlan(id, { change: ['muda o treino do aluno'], why: 'pedido da pessoa', repos, files: [], test: ['gerar os cenários'] })
  await svc.approvePlan(id)
}

async function setup() {
  const sb = await sandbox()
  const sessions = fakeSessions()
  const plans: PlanLike[] = []
  const store = new WorkStore(sb.data)
  const svc = new WorksService({
    store,
    roots: sb.roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: { sessions: sessions.mgr, dataDir: sb.data, roots: sb.roots, apiBase: 'http://127.0.0.1:4762', worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [], knowledge: '# operador' },
    plans: async () => plans,
    activity: async () => undefined,
    kbDev: async (args) => {
      plans.push({ vault: 'nxt', slug: args[1], status: 'draft', tasks: [] })
      return { ok: true, output: 'ok' }
    },
    readEvents: async (id) => sessions.events.get(id) ?? [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
    playbook: '/vault-nxt/10-projects/nxt-app-workout/guides/novo-produto-playbook.md',
  })
  // acesso de verdade: loopback sem token não vale; cada teste usa um token com as capacidades que quer
  const access = createAccess({ dataDir: sb.data, loopbackRole: null })
  const app = new Hono()
  access.install(app)
  const ctx = { roots: sb.roots, dataDir: sb.data, cfg: { worktreesDir: join(sb.root, 'worktrees') } } as unknown as AppContext
  registerAttachments(app, ctx)
  mount(app, svc)
  registerRules(app, ctx)
  const { token: admin } = await access.store.create({ name: 'admin', role: 'admin' })
  const tokenWith = async (caps: string[]) => (await access.store.create({ name: caps.join(','), capabilities: caps as never })).token
  const call = async <T>(method: string, path: string, body?: unknown, token = admin) => {
    const res = await app.request(path, { method, headers: { 'x-nxtag-token': token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, NET)
    return { status: res.status, body: (await res.json()) as T }
  }
  const upload = async (name: string, bytes: Uint8Array, token = admin) => {
    const form = new FormData()
    form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], name))
    const res = await app.request('/api/attachments', { method: 'POST', headers: { 'x-nxtag-token': token }, body: form }, NET)
    return { status: res.status, body: (await res.json()) as { id: string; error?: string; missing?: string } }
  }
  /** Estado das mains: status (inclusive não rastreados), HEAD e branch. */
  const mainState = () => Object.values(sb.roots).map((r) => sh(r, 'status', '--porcelain', '--untracked-files=all') + sh(r, 'rev-parse', 'HEAD') + sh(r, 'branch', '--show-current'))
  const worktreeDirs = () => (existsSync(join(sb.root, 'worktrees')) ? readdirSync(join(sb.root, 'worktrees')) : [])
  return { ...sb, ...sessions, plans, store, svc, call, upload, tokenWith, mainState, worktreeDirs, admin }
}

const promptOf = (t: { created: Created[] }, i: number) => t.created[i]?.prompt ?? ''

// Cenários: "Anexar arquivos a um pedido", "Anexo fica com o trabalho"
test('pedir ajuste com anexos: ficam na pasta do trabalho, o operador recebe a lista (md das tabelas, Read no resto) e nada vai para a main', async () => {
  const t = await setup()
  const before = t.mainState()
  const x = (await t.upload('Planilha do coach.xlsx', XLSX)).body.id
  const f = (await t.upload('foto do quadro.jpg', JPEG)).body.id
  const r = await t.call<{ workId: string }>('POST', '/api/works', { product: 'weight-training', text: 'Ajustar o treino conforme a planilha e a foto', attachments: [x, f] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const id = r.body.workId
  const dir = join(t.data, 'works', id, 'attachments')
  assert.deepEqual(readdirSync(dir).sort(), ['01-planilha-do-coach.xlsx', '01-planilha-do-coach.xlsx.md', '02-foto-do-quadro.jpg'])
  const prompt = promptOf(t, 0)
  assert.match(prompt, /“Planilha do coach\.xlsx” — planilha \(xlsx\)/)
  assert.ok(prompt.includes(`tabelas em markdown (leia este arquivo, não o original): ${join(dir, '01-planilha-do-coach.xlsx.md')}`))
  assert.ok(prompt.includes(`leia com a ferramenta Read: ${join(dir, '02-foto-do-quadro.jpg')}`))
  assert.match(prompt, /Diga de qual anexo veio cada item; o que não entender, pergunte\./)

  // detalhe lista os anexos (nome, tamanho, tipo), sem caminho
  const d = await t.call<WorkDetail>('GET', `/api/works/${id}`)
  assert.deepEqual(d.body.attachments?.map((a) => [a.name, a.size, a.kind]), [['Planilha do coach.xlsx', XLSX.length, 'xlsx'], ['foto do quadro.jpg', JPEG.length, 'image']])
  assert.ok(!JSON.stringify(d.body.attachments).includes(t.data))

  // já presos: não dá para apagar nem usar de novo
  assert.equal((await t.call('DELETE', `/api/attachments/${x}`)).status, 404)
  assert.equal((await t.call('POST', '/api/works', { text: 'de novo', attachments: [x] })).status, 400)

  // worktree: a conversa reabre lá com a pasta de anexos nas additionalDirectories (só leitura)
  await approvePlan(t.svc, id, ['agents'])
  await t.svc.prepare(id, ['agents'])
  await new Promise((res) => setTimeout(res, 50))
  const moved = t.created.at(-1)!
  assert.notEqual(moved.cwd, join(t.data, 'works', id))
  assert.ok(moved.additionalDirectories?.includes(dir), JSON.stringify(moved.additionalDirectories))

  // anexo numa mensagem depois: numerado em seguida, com a lista no texto
  const p = (await t.upload('livro.pdf', PDF)).body.id
  const m = await t.call<{ ok: boolean }>('POST', `/api/works/${id}/session/messages`, { text: 'mais um', attachments: [p] })
  assert.equal(m.status, 200, JSON.stringify(m.body))
  assert.ok(readdirSync(dir).includes('03-livro.pdf'))
  assert.match(t.sent.at(-1)!.text, /mais um[\s\S]*“livro\.pdf” — PDF[\s\S]*leia com a ferramenta Read/)

  // nenhum anexo em repo NXT: as mains continuam iguais (inclusive sem arquivo novo não rastreado)
  assert.deepEqual(t.mainState(), before)
  for (const r of Object.values(t.roots)) assert.equal(sh(r, 'ls-files', '--others').trim(), '')
})

// Cenários: "Limites de anexo" (11º) e "Pedido sem anexo continua possível sem anexos:enviar"
test('11º anexo recusado com a mensagem; sem anexos:enviar o texto passa e o anexo dá 403', async () => {
  const t = await setup()
  const ids: string[] = []
  for (let i = 0; i < 11; i++) ids.push((await t.upload(`f${i}.jpg`, JPEG)).body.id)
  const eleven = await t.call<{ error: string; code: string }>('POST', '/api/works', { text: 'muitos', attachments: ids })
  assert.equal(eleven.status, 400)
  assert.equal(eleven.body.error, 'No máximo 10 anexos por pedido.')
  assert.equal((await t.store.list()).length, 0, 'nada criado')

  const semAnexo = await t.tokenWith(['ver', 'trabalhos:criar', 'trabalhos:operar'])
  const up = await t.upload('a.jpg', JPEG, semAnexo)
  assert.equal(up.status, 403)
  assert.equal(up.body.missing, 'anexos:enviar')
  const comAnexo = await t.call<{ missing: string }>('POST', '/api/works', { text: 'com anexo', attachments: [ids[0]] }, semAnexo)
  assert.equal(comAnexo.status, 403)
  assert.equal(comAnexo.body.missing, 'anexos:enviar')
  assert.equal((await t.store.list()).length, 0)
  const texto = await t.call<{ workId: string }>('POST', '/api/works', { text: 'só texto, sem anexo' }, semAnexo)
  assert.equal(texto.status, 200, JSON.stringify(texto.body))
  const msg = await t.call<{ missing: string }>('POST', `/api/works/${texto.body.workId}/session/messages`, { text: 'oi', attachments: [ids[1]] }, semAnexo)
  assert.equal(msg.status, 403)
  assert.equal((await t.call('POST', `/api/works/${texto.body.workId}/session/messages`, { text: 'oi' }, semAnexo)).status, 200)
  assert.ok(existsSync(join(t.data, 'attachments', 'staging', ids[1])), 'o anexo recusado não saiu do staging')
})

// Cenários: "Operador interpreta e propõe a mudança", "Operador pergunta em vez de inventar"
test('mudar regras com planilha e foto: proposta item a item com a origem; nada no worktree antes do aceite; aceite vira change-set', async () => {
  const t = await setup()
  const before = t.mainState()
  const rules = (await t.call<RulesView>('GET', `/api/products/weight-training/rules?generator=${GEN}`)).body
  const week = rules.generator.periodization[0]
  const tier = Object.keys(week.byTier)[0]
  const x = (await t.upload('planilha nova.xlsx', XLSX)).body.id
  const f = (await t.upload('foto do quadro.jpg', JPEG)).body.id
  const opened = await t.call<{ workId: string }>('POST', '/api/works', {
    product: 'weight-training',
    kind: 'regras',
    about: `mudar:${GEN}`,
    text: 'O coach mandou a planilha e a foto do quadro com a mudança',
    attachments: [x, f],
    rules: { generator: GEN, changes: [], mode: 'mudar', hasSource: true },
  })
  assert.equal(opened.status, 200, JSON.stringify(opened.body))
  const id = opened.body.workId
  let rec = (await t.store.get(id))!
  assert.equal(rec.proposal?.status, 'waiting')
  assert.deepEqual(rec.rules?.changes, [])
  const prompt = promptOf(t, 0)
  assert.match(prompt, /\*\*proponha\*\* a mudança item a item/)
  assert.ok(prompt.includes(`/api/works/${id}/proposal`))
  assert.match(prompt, /nunca\*\* vira valor inventado/)

  // antes do aceite: o app recusa preparar worktree
  await assert.rejects(t.svc.prepare(id, ['agents']), /aceite a proposta antes/)
  assert.equal((await t.call('POST', `/api/works/${id}/prepare`, { repos: ['agents'] })).status, 409)

  // recusas: item sem from, origem desconhecida, nome fora da lista
  const semFrom = await t.call<{ error: string }>('POST', `/api/works/${id}/proposal`, { items: [{ change: { kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' } }], questions: [] })
  assert.equal(semFrom.status, 400)
  assert.match(semFrom.body.error, /item 1: diga de onde veio/)
  const origem = await t.call<{ error: string }>('POST', `/api/works/${id}/proposal`, { items: [{ change: { kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' }, from: 'whatsapp' }] })
  assert.match(origem.body.error, /origem desconhecida “whatsapp”/)
  const nome = await t.call<{ error: string }>('POST', `/api/works/${id}/proposal`, { items: [{ change: { kind: 'add', exercise: 'Kettlebell Inventado', tier: 'A' }, from: 'planilha nova.xlsx' }] })
  assert.match(nome.body.error, /o nome não está na lista do catálogo/)
  assert.equal((await t.store.get(id))!.proposal?.status, 'waiting')

  // proposta válida: um item de cada anexo + pergunta do que não deu para ler
  const items = [
    { change: { kind: 'tier', exercise: 'Afundo BW', from: 'B', to: 'A' }, from: 'planilha nova.xlsx' },
    { change: { kind: 'period', week: week.week, field: 'sets', tier, from: '', to: '99' }, from: 'foto do quadro.jpg' },
  ]
  const ok = await t.call<Proposal>('POST', `/api/works/${id}/proposal`, { items, questions: ['Na foto, a coluna de RIR da semana 2 está ilegível: qual o valor?'] })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.deepEqual(ok.body.items.map((i) => i.from), ['planilha nova.xlsx', 'foto do quadro.jpg'])
  assert.equal(ok.body.items[0].summary, '“Afundo BW”: tier B → A')
  assert.match(ok.body.items[1].summary, new RegExp(`Semana ${week.week}, séries do tier ${tier}: .* → 99`))
  const d = await t.call<WorkDetail>('GET', `/api/works/${id}`)
  assert.equal(d.body.proposal?.status, 'proposed')
  assert.deepEqual(d.body.rules?.changes, [], 'nada aplicado antes do aceite')
  const listed = (await t.call<{ id: string; need?: string }[]>('GET', '/api/works')).body.find((w) => w.id === id)
  assert.match(listed?.need ?? '', /^Proposta de mudança pronta para você revisar: 2 itens e 1 pergunta/)
  assert.deepEqual(t.worktreeDirs(), [], 'nenhum worktree antes do aceite')

  // pedir correções: vai ao operador; aceitar fica travado até a proposta nova
  const rev = await t.call<WorkDetail>('POST', `/api/works/${id}/proposal/revise`, { text: 'o afundo fica em B; só a periodização muda' })
  assert.equal(rev.status, 200)
  assert.equal(rev.body.proposal?.status, 'revising')
  assert.match(t.sent.at(-1)!.text, /Pedidos de correção da proposta:\n\no afundo fica em B/)
  assert.equal((await t.call('POST', `/api/works/${id}/proposal/accept`)).status, 409)

  // sem regras:editar não aceita
  const op = await t.tokenWith(['ver', 'trabalhos:operar'])
  await t.call('POST', `/api/works/${id}/proposal`, { items: [items[1]], questions: [] }, op)
  const denied = await t.call<{ missing: string }>('POST', `/api/works/${id}/proposal/accept`, undefined, op)
  assert.equal(denied.status, 403)
  assert.equal(denied.body.missing, 'regras:editar')

  // aceitar: vira o change-set do trabalho regras e o operador recebe o brief da T06
  const acc = await t.call<WorkDetail>('POST', `/api/works/${id}/proposal/accept`)
  assert.equal(acc.status, 200, JSON.stringify(acc.body))
  rec = (await t.store.get(id))!
  assert.equal(rec.proposal?.status, 'accepted')
  assert.equal(rec.rules?.changes.length, 1)
  assert.equal(rec.rules?.changes[0].kind, 'period')
  assert.ok(acc.body.rules?.checklist.some((c) => c.path === `skills/${GEN}/rules.json`))
  const brief = t.sent.at(-1)!.text
  assert.match(brief, /A pessoa aceitou a proposta \(1 item\)/)
  assert.match(brief, /Checklist de cópias/)
  assert.match(brief, /Nada de seed, deploy, push ou merge/)
  assert.equal((await t.call('POST', `/api/works/${id}/proposal`, { items, questions: [] })).status, 409, 'proposta aceita não muda mais')
  assert.deepEqual(t.mainState(), before)
  // agora o worktree pode existir
  await t.svc.prepare(id, ['agents'])
  assert.equal(t.worktreeDirs().length, 1)
  assert.deepEqual(t.mainState(), before)
})

const RULES = {
  tiers: [{ tier: 'S', label: 'composto âncora' }, { tier: 'A' }],
  exercises: [{ name: 'Goblet Squat', tier: 'S', group: 'quadríceps', equipment: 'kettlebell' }],
  splits: [{ freq: 3, name: 'Full body', days: [{ label: 'A', exercises: ['Goblet Squat'] }] }],
  phases: [{ id: 'base', name: 'Base', deload: false }, { id: 'deload', name: 'Deload', deload: true }],
  periodization: [{ week: 1, phaseId: 'base', byTier: { S: { sets: '3', reps: '8' } } }, { week: 4, phaseId: 'deload', byTier: {} }],
  constraints: { daysPerWeek: [2, 3] },
}

// Cenários: "Produto novo só por prompt", "Assistente pede os dados do produto",
// "Revisar as regras propostas", "Aceitar abre o trabalho novo-produto"
test('produto novo só por prompt: rascunho invisível → regras com lacunas → aceite abre novo-produto com worktrees nos 3 repos e a fonte única; main intacta', async () => {
  const t = await setup()
  const before = t.mainState()
  const r = await t.call<{ draftId: string }>('POST', '/api/products/drafts', { text: 'Produto de kettlebell em casa, 3 tiers, 2 ou 3 dias por semana' })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const id = r.body.draftId
  // rascunho: não aparece em Trabalhos, não tem detalhe de trabalho, não tem worktree
  assert.deepEqual((await t.call<unknown[]>('GET', '/api/works')).body, [])
  assert.equal((await t.call('GET', `/api/works/${id}`)).status, 404)
  assert.equal((await t.call('POST', `/api/works/${id}/prepare`, { repos: ['agents'] })).status, 409)
  assert.deepEqual(t.worktreeDirs(), [])
  const prompt = promptOf(t, 0)
  assert.equal(t.created[0].cwd, join(t.data, 'works', id))
  assert.match(prompt, /Sem anexos: siga só com o texto do pedido\./)
  assert.match(prompt, /ProductRulesSchema/)
  assert.match(prompt, /\*\*Lacuna nunca é preenchida por suposição\.\*\*/)
  assert.match(prompt, /nome: — \(pergunte\) · slug: — \(pergunte\) · modalidade: — \(pergunte\) · família base: — \(pergunte/)
  assert.match(prompt, /não prepare worktree, não edite repo nenhum, nada de seed, deploy, push ou merge/)

  // regras propostas: inválidas são recusadas pelo zod; válidas com lacunas
  const bad = await t.call<{ error: string }>('POST', `/api/products/drafts/${id}/rules`, { rules: { exercises: [{ tier: 'S' }] }, gaps: [] })
  assert.equal(bad.status, 400)
  assert.match(bad.body.error, /exercises\.0\.name/)
  const orphan = await t.call<{ error: string }>('POST', `/api/products/drafts/${id}/rules`, { rules: { phases: [], periodization: [{ week: 1, phaseId: 'x', byTier: {} }] } })
  assert.match(orphan.body.error, /fase x, que não está em phases/)
  const gaps = [{ field: 'constraints.weeks', question: 'Quantas semanas tem o ciclo?' }, { field: 'constraints.durations', question: 'Quanto tempo dura cada sessão?' }]
  const ok = await t.call<DraftView>('POST', `/api/products/drafts/${id}/rules`, { rules: RULES, gaps })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.equal(ok.body.state, 'proposed')
  assert.deepEqual(ok.body.gaps, gaps)
  assert.equal(ok.body.rules && 'weeks' in (ok.body.rules.constraints as object), false, 'lacuna fica de fora, nunca suposta')

  // pedir correções vai ao operador do rascunho
  const rev = await t.call<DraftView>('POST', `/api/products/drafts/${id}/revise`, { text: 'tier A também tem reps 10-12' })
  assert.equal(rev.body.state, 'revising')
  assert.match(t.sent.at(-1)!.text, /Pedidos de correção das regras propostas:\n\ntier A também tem reps 10-12/)
  await t.call('POST', `/api/products/drafts/${id}/rules`, { rules: RULES, gaps })

  // sem produtos:criar: aceitar e criar rascunho dão 403
  const semCriar = await t.tokenWith(['ver', 'trabalhos:criar', 'trabalhos:operar', 'anexos:enviar'])
  const d403 = await t.call<{ missing: string }>('POST', `/api/products/drafts/${id}/accept`, { name: 'X', slug: 'x', modality: 'y', baseFamily: 'nxt-lift' }, semCriar)
  assert.equal(d403.status, 403)
  assert.equal(d403.body.missing, 'produtos:criar')
  assert.equal((await t.call('POST', '/api/products/drafts', { text: 'outro' }, semCriar)).status, 403)

  // o assistente pede nome, slug, modalidade e família base: sem eles não aceita
  const missing = await t.call<{ error: string }>('POST', `/api/products/drafts/${id}/accept`, { name: 'Kettlebell em Casa' })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error, 'falta: slug, modalidade, família base')
  assert.equal((await t.call('POST', `/api/products/drafts/${id}/accept`, { name: 'K', slug: 'Kettle Bell', modality: 'm', baseFamily: 'nxt-lift' })).status, 400)
  assert.equal((await t.call('POST', `/api/products/drafts/${id}/accept`, { name: 'K', slug: 'running', modality: 'm', baseFamily: 'nxt-lift' })).status, 409)

  const acc = await t.call<{ workId: string }>('POST', `/api/products/drafts/${id}/accept`, { name: 'Kettlebell em Casa', slug: 'kettlebell-home', modality: 'Musculação em casa', baseFamily: 'nxt-lift' })
  assert.equal(acc.status, 200, JSON.stringify(acc.body))
  assert.equal(acc.body.workId, id)
  const rec = (await t.store.get(id))!
  assert.equal(rec.kind, 'novo-produto')
  assert.equal(rec.draft, undefined)
  assert.equal(rec.branch, `nxtag/${id}-kettlebell-home`)
  assert.deepEqual(rec.worktrees.map((w) => w.repo), ['agents', 'mastra', 'app'])
  assert.equal(t.plans[0]?.slug, `nxtag-${id}-kettlebell-home`)
  // fonte única no worktree (válida no zod), nunca na main
  const wtAgents = rec.worktrees[0].path
  const source = JSON.parse(readFileSync(join(wtAgents, 'skills/kettlebell-home/rules.json'), 'utf8'))
  assert.ok(ProductRulesSchema.safeParse(source).success, JSON.stringify(ProductRulesSchema.safeParse(source).error?.issues))
  assert.equal(source.origin, 'fonte-unica')
  assert.equal(source.constraints.weeks, undefined)
  assert.ok(!existsSync(join(t.roots.agents, 'skills/kettlebell-home')))
  assert.deepEqual(t.mainState(), before, 'a main dos 3 repos continua sem alterações')

  // o operador reabre no worktree do agents com o playbook: spec e protótipo como validação humana
  await new Promise((res) => setTimeout(res, 50))
  const moved = t.created.at(-1)!
  assert.equal(moved.cwd, wtAgents)
  assert.match(moved.prompt ?? '', /## Trabalho novo-produto: Kettlebell em Casa \(`kettlebell-home`\)/)
  assert.match(moved.prompt ?? '', /novo-produto-playbook\.md/)
  assert.match(moved.prompt ?? '', /\*\*Spec\*\*[^\n]*⛔ \*\*pare e peça a validação da pessoa\*\*/)
  assert.match(moved.prompt ?? '', /\*\*Protótipo\*\*[^\n]*⛔ \*\*pare e peça a validação da pessoa\*\*/)
  assert.match(moved.prompt ?? '', /constraints\.weeks: Quantas semanas tem o ciclo\?/)
  assert.match(moved.prompt ?? '', /Nada de seed, deploy, push ou merge/)

  // agora aparece em Trabalhos com o produto que está nascendo
  const list = (await t.call<{ id: string; kind: string; newProduct?: { slug: string } }[]>('GET', '/api/works')).body
  assert.deepEqual(list.map((w) => [w.id, w.kind, w.newProduct?.slug]), [[id, 'novo-produto', 'kettlebell-home']])
  const detail = (await t.call<WorkDetail>('GET', `/api/works/${id}`)).body
  assert.deepEqual(detail.newProductRules?.gaps, gaps)
  assert.equal((await t.call('POST', `/api/products/drafts/${id}/accept`, {})).status, 409, 'aceitar de novo não faz nada')
})

// Cenário: "Produto novo com anexos"
test('produto novo com planilha e PDF: anexos na pasta do rascunho e o reconhecido/não reconhecido por anexo', async () => {
  const t = await setup()
  const x = (await t.upload('nxt-kettlebell-v1.xlsx', XLSX)).body.id
  const p = (await t.upload('metodo do coach.pdf', PDF)).body.id
  const semAnexo = await t.tokenWith(['ver', 'produtos:criar'])
  assert.equal((await t.call('POST', '/api/products/drafts', { text: 'x', attachments: [x] }, semAnexo)).status, 403)
  const r = await t.call<{ draftId: string }>('POST', '/api/products/drafts', { text: '', attachments: [x, p], name: 'Kettlebell', baseFamily: 'nxt-lift' })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const id = r.body.draftId
  const dir = join(t.data, 'works', id, 'attachments')
  assert.deepEqual(readdirSync(dir).sort(), ['01-nxt-kettlebell-v1.xlsx', '01-nxt-kettlebell-v1.xlsx.md', '02-metodo-do-coach.pdf'])
  const prompt = promptOf(t, 0)
  assert.match(prompt, /\(sem texto: só anexos\)/)
  assert.match(prompt, /nome: Kettlebell · slug: — \(pergunte\)/)
  assert.ok(prompt.includes(`/api/products/drafts/${id}/recognized`))
  assert.ok(prompt.includes(join(dir, '01-nxt-kettlebell-v1.xlsx.md')))

  const unknown = await t.call<{ error: string }>('POST', `/api/products/drafts/${id}/recognized`, { perAttachment: [{ name: 'outra.xlsx', recognized: [], unrecognized: [] }] })
  assert.equal(unknown.status, 400)
  const per = [
    { name: 'nxt-kettlebell-v1.xlsx', recognized: ['aba TIER LIST: 1 exercício'], unrecognized: ['aba Rascunho'] },
    { name: 'metodo do coach.pdf', recognized: [], unrecognized: ['PDF sem tabela: não achei a periodização'] },
  ]
  const ok = await t.call<DraftView>('POST', `/api/products/drafts/${id}/recognized`, { perAttachment: per })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.body.recognized, per)
  assert.deepEqual(ok.body.attachments.map((a) => a.name), ['nxt-kettlebell-v1.xlsx', 'metodo do coach.pdf'])
  assert.equal(ok.body.state, 'reading')
  assert.equal((await t.call('POST', `/api/products/drafts/${id}/accept`, { slug: 'kb', modality: 'm' })).status, 409, 'sem regras propostas não aceita')
})
