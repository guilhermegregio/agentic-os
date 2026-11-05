// Fluxo do trabalho (plano agentic-nxt-fluxo-do-trabalho, T05) contra o contrato
// `agentic-nxt-fluxo-do-trabalho.feature`: investigar só lendo → trava antes do plano
// (guard e preparar) → plano no topo, pedir ajuste e aprovar → alterações visíveis no
// topo → testar com este trabalho e o item cobrado → validar recusado → delegação na
// conversa → as 7 etapas com uma só atual, também no celular (390 px).
//
// O operador é o falso do `e2e/server.ts` (sem Claude): `POST /api/__e2e/works/:id/act`
// faz ele ler, delegar e chamar ferramentas — cada chamada passa pelo guard REAL da
// sessão; `/operate` e `/edit` fazem as alterações dele nos worktrees do sandbox.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { sandboxPaths } from './sandbox.js'

const API = `http://127.0.0.1:${process.env.NXTAG_E2E_API_PORT ?? 4767}`
const ASK = 'e2e fluxo: o avançado com lesão de ombro precisa de RIR mais alto na semana 3'
const STAGES = ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar']
const RENDER = 'packages/nxt-lift-advanced-lesao-script/src/render.ts'
const SKILL = 'skills/nxt-lift-avancado-lesao/SKILL.md'
const NEW_FILE = 'packages/nxt-lift-advanced-lesao-script/NOTAS-e2e.md'
const FIX = 'deixe o iniciante de fora e teste também a semana 4'
const TASK = 'rodar pnpm verify nos 3 scripts avançados'
const sb = sandboxPaths()

test.describe.configure({ mode: 'serial' })

let workId = ''
let branch = ''

type Stage = { label: string; state: 'done' | 'current' | 'todo'; text: string }
type Detail = {
  id: string
  branch: string
  status: string
  plan: { id: string }
  worktrees: { repo: string; path: string; branch: string }[]
  workPlan: { status: string; approvedAt?: string; approvedBy?: string }
  progress: { stages: Stage[] }
  session: { id: string; model: string; messages: { role: string; text: string }[] }
  ready: { id: string; done: boolean; evidence?: string }[]
  lastChangeAt?: string
  lastHumanTestAt?: string
  testLink: string
}

const api = async <T>(request: APIRequestContext, method: 'GET' | 'POST', path: string, data?: unknown): Promise<T> => {
  const r = method === 'GET' ? await request.get(`${API}${path}`) : await request.post(`${API}${path}`, { data: data ?? {} })
  expect(r.ok(), `${method} ${path} → ${r.status()} ${await r.text()}`).toBeTruthy()
  return (await r.json()) as T
}
const detail = (request: APIRequestContext, id = workId) => api<Detail>(request, 'GET', `/api/works/${id}`)

/** O operador falso age na conversa do trabalho; devolve a decisão do guard de cada ação (`null` = seguiu). */
const act = async (request: APIRequestContext, actions: unknown[], id = workId) => (await api<{ verdicts: (string | null)[] }>(request, 'POST', `/api/__e2e/works/${id}/act`, { actions })).verdicts

const PLAN = {
  change: ['O avançado com lesão de ombro passa a treinar com RIR mais alto na semana 3.'],
  why: 'Com o ombro machucado, chegar perto da falha aumenta o risco.',
  repos: [
    { repo: 'mastra', why: 'o script que monta o treino do avançado com lesão' },
    { repo: 'agents', why: 'a skill que descreve a regra para o coach' },
  ],
  files: [
    { repo: 'mastra', path: RENDER, note: 'o RIR do avançado com lesão sobe na semana 3' },
    { repo: 'agents', path: SKILL, note: 'a regra da lesão de ombro escrita para o coach' },
  ],
  test: ['Gerar o cenário do ombro no ar × neste trabalho e conferir o RIR.'],
}

/** A pessoa testa com este trabalho (pedido por socket, sem o token do assistente = teste seu). */
const humanTest = async (request: APIRequestContext, id = workId) => {
  await new Promise((r) => setTimeout(r, 1_100)) // o commit conta até o fim do segundo dele
  await api(request, 'POST', '/api/lab/runs?wait=1', {
    target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
    source: { kind: 'worktree', workId: id },
    input: { product: 'weight-training', anamnese: {}, semana: 3 },
    batch: { scenarios: ['wt-adv-ombro'], semanas: [3], compareWithMain: true },
  })
}

const stagesOf = (page: Page) => page.getByRole('region', { name: 'etapas do trabalho' })
const stage = (page: Page, label: string) => stagesOf(page).locator('li').filter({ has: page.getByText(label, { exact: true }) })
const planCard = (page: Page) => page.locator('#plano')
const conversation = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Conversa com o assistente' }) })
const readyItem = (page: Page) => page.locator('li').filter({ hasText: 'Testado por você depois da última alteração' })

/** As 7 etapas na ordem, uma só atual e ela é a primeira que ainda não está feita (na tela e na API). */
async function oneCurrent(page: Page, request: APIRequestContext, expected: string) {
  const items = stagesOf(page).locator('li')
  await expect(items).toHaveCount(7)
  for (const [i, label] of STAGES.entries()) await expect(items.nth(i)).toContainText(label)
  const current = stagesOf(page).locator('li[aria-current="step"]')
  await expect(current).toHaveCount(1)
  await expect(current).toContainText(expected)
  const { progress } = await detail(request)
  const first = progress.stages.findIndex((s) => s.state !== 'done')
  expect(progress.stages.filter((s) => s.state === 'current').map((s) => s.label)).toEqual([expected])
  expect(progress.stages[first].label).toBe(expected)
  // as feitas antes dela com ✓, as de depois com o número
  for (let i = 0; i < 7; i++) await expect(items.nth(i).locator('span').first()).toHaveText(i < first ? '✓' : String(i + 1))
}

// --- Investigar só lendo --------------------------------------------------------------

test('trabalho novo começa investigando: só leitura, arquivos lidos por repo, cabeçalho sem branch nem plano', async ({ page, request }) => {
  workId = (await api<{ id: string }>(request, 'POST', '/api/works', { text: ASK })).id
  await act(request, [
    { read: { repo: 'mastra', path: RENDER } },
    { read: { repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/generate.ts' } },
    { read: { repo: 'mastra', path: RENDER } }, // ler de novo o mesmo não conta duas vezes
    { read: { repo: 'agents', path: SKILL } },
  ])
  const d = await detail(request)
  branch = d.branch

  await page.goto(`/works/${workId}`)
  await expect(page.getByRole('heading', { name: 'Agora: investigando — só leitura' })).toBeVisible()
  const top = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Agora: investigando — só leitura' }) })
  await expect(top.getByText('Nada é alterado nesta etapa.')).toBeVisible()
  await expect(top.getByText(/📖 nxtapp-vps \(no ar\) · 2 arquivos lidos/)).toBeVisible()
  await expect(top.getByText(/📖 nxt-training-agents \(no ar\) · 1 arquivo lido/)).toBeVisible()
  await expect(stage(page, 'Investigar')).toContainText('investigando — só leitura · nada é alterado nesta etapa')

  // o cabeçalho não mostra o que ainda não existe: nem a branch nem o plano
  expect(d.worktrees).toEqual([])
  await expect(page.getByText(branch).filter({ visible: true })).toHaveCount(0)
  await expect(page.getByText(d.plan.id).filter({ visible: true })).toHaveCount(0)
  await oneCurrent(page, request, 'Investigar')
})

test('etapas futuras dizem só o que o app cobra; seletores da conversa seguem "auto" e Opus', async ({ page }) => {
  await page.goto(`/works/${workId}`)
  await expect(stage(page, 'Alterando')).toContainText('travado até você aprovar o plano')
  await expect(stage(page, 'Testar')).toContainText('cobra um teste seu depois da última alteração')
  await expect(stage(page, 'Sua validação')).toContainText('abre quando o "Pronto para validar" fechar')
  await expect(stage(page, 'Pronto para produção')).toContainText('vem depois da sua validação')
  await expect(stage(page, 'No ar')).toContainText('vem depois que você mergeia e publica')

  const chat = conversation(page)
  const mode = chat.getByLabel('modo de permissão')
  await expect(mode).toHaveValue('auto')
  expect((await mode.locator('option').allInnerTexts()).map((t) => t.trim())).toEqual(['manual', 'edições', 'auto'])
  const model = chat.getByLabel('modelo')
  await expect(model).toHaveValue('opus')
  expect((await model.locator('option').allInnerTexts()).map((t) => t.trim())).toEqual(['Opus', 'Sonnet', 'Haiku'])
})

test('antes do plano aprovado: o guard nega editar, criar e apagar (também vindo de subagente) e o app recusa preparar', async ({ page, request }) => {
  const verdicts = await act(request, [
    { tool: 'Edit', input: { file_path: join(sb.roots.mastra, RENDER), old_string: 'a', new_string: 'b' } },
    { tool: 'Write', input: { file_path: join(sb.worktreesDir, 'qualquer', 'novo.ts'), content: 'x' } },
    { tool: 'Bash', input: { command: `rm ${join(sb.roots.agents, SKILL)}` } },
    // delegação obedece as mesmas travas
    { tool: 'Write', input: { file_path: join(sb.roots.mastra, NEW_FILE), content: 'x' }, agentType: 'aplicador' },
    { tool: 'Bash', input: { command: `cd ${sb.roots.mastra} && make deploy-mastra` }, agentType: 'verificador' },
  ])
  for (const v of verdicts.slice(0, 4)) expect(v).toMatch(/falta o plano aprovado/)
  expect(verdicts[4]).toMatch(/negado pelo guard de deploy.*make deploy-mastra/)

  await page.goto(`/works/${workId}`)
  const chat = conversation(page)
  await expect(chat.getByText(/falta o plano aprovado/).first()).toBeVisible()
  await expect(chat.getByText('Write · subagente aplicador')).toBeVisible()
  await expect(chat.getByText('Bash · subagente verificador')).toBeVisible()

  // preparar sem plano aprovado: recusado com o motivo e nenhum worktree criado
  const r = await request.post(`${API}/api/works/${workId}/prepare`, { data: { repos: ['mastra'] } })
  expect(r.status()).toBe(409)
  expect(((await r.json()) as { error: string }).error).toMatch(/aprove o plano primeiro/)
  expect((await detail(request)).worktrees).toEqual([])
  for (const repo of ['mastra', 'agents'] as const) expect(execFileSync('git', ['-C', sb.roots[repo], 'worktree', 'list'], { encoding: 'utf8' })).not.toContain(branch)
})

// --- Plano para aprovar ---------------------------------------------------------------

test('o plano aparece no topo com as cinco partes e o assistente fica parado esperando você', async ({ page, request }) => {
  await api(request, 'POST', `/api/works/${workId}/plan`, PLAN)
  await page.goto(`/works/${workId}`)
  // antes de qualquer outro card
  await expect(page.locator('h2').first()).toHaveText('Plano para você aprovar')
  const card = planCard(page)
  await expect(card.getByText('O que muda para o aluno')).toBeVisible()
  await expect(card.getByText(PLAN.change[0])).toBeVisible()
  await expect(card.getByText('Por quê')).toBeVisible()
  await expect(card.getByText(PLAN.why)).toBeVisible()
  await expect(card.getByText('Onde (2 repos · 2 arquivos previstos)')).toBeVisible()
  for (const r of PLAN.repos) await expect(card.getByText(r.why)).toBeVisible()
  await expect(card.getByText('nxtapp-vps', { exact: true })).toBeVisible()
  await expect(card.getByText('nxt-training-agents', { exact: true })).toBeVisible()
  await expect(card.getByText('nxt-lift-advanced-lesao-script/…/render.ts')).toBeVisible()
  for (const f of PLAN.files) await expect(card.getByText(f.note)).toBeVisible()
  await expect(card.getByText('Como vai ser testado')).toBeVisible()
  await expect(card.getByText(PLAN.test[0])).toBeVisible()
  await expect(card.getByText('🔒 nada é alterado antes do seu aceite')).toBeVisible()
  await expect(card.getByRole('button', { name: 'pedir ajuste' })).toBeEnabled()
  await expect(card.getByRole('button', { name: '✓ aprovar o plano' })).toBeEnabled()

  // esperando você: estado do trabalho, a conversa parada e a escrita travada
  expect((await detail(request)).status).toBe('waiting-human')
  await expect(page.getByText('esperando você').first()).toBeVisible()
  await expect(conversation(page).getByText('⏸ parado, esperando você')).toBeVisible()
  await expect(stage(page, 'Plano')).toContainText('esperando você aprovar ou pedir ajuste')
  await expect(stage(page, 'Alterando')).toContainText('travado até você aprovar o plano')
  expect(await act(request, [{ tool: 'Write', input: { file_path: join(sb.roots.mastra, RENDER), content: 'x' } }])).toEqual([expect.stringMatching(/falta o plano aprovado/)])
  await oneCurrent(page, request, 'Plano')
})

test('pedir ajuste: o texto vai para a conversa, o card mostra "ajuste pedido" e a escrita segue travada; o plano novo volta a esperar você', async ({ page, request }) => {
  await page.goto(`/works/${workId}`)
  const card = planCard(page)
  await card.getByRole('button', { name: 'pedir ajuste' }).click()
  await card.getByPlaceholder(/o que ajustar/).fill(FIX)
  await card.getByRole('button', { name: 'mandar ajuste' }).click()

  await expect(card.getByRole('heading', { name: 'Plano: ajuste pedido' })).toBeVisible()
  await expect(card.getByText(new RegExp(`^ajuste pedido .+: ${FIX}$`))).toBeVisible()
  await expect(card.getByRole('button', { name: '✓ aprovar o plano' })).toBeDisabled()
  await expect(conversation(page).getByText(new RegExp(`A pessoa pediu ajuste no plano:\\s+${FIX}`))).toBeVisible()
  expect((await detail(request)).session.messages.some((m) => m.role === 'user' && m.text.includes(FIX))).toBe(true)
  // a escrita continua travada
  expect(await act(request, [{ tool: 'Edit', input: { file_path: join(sb.roots.mastra, RENDER), old_string: 'a', new_string: 'b' } }])).toEqual([expect.stringMatching(/falta o plano aprovado/)])
  expect((await request.post(`${API}/api/works/${workId}/plan/approve`)).status()).toBe(409)

  // o assistente manda o plano novo: volta a esperar você
  await api(request, 'POST', `/api/works/${workId}/plan`, { ...PLAN, test: [...PLAN.test, 'Gerar também a semana 4.'] })
  await page.reload()
  await expect(card.getByRole('heading', { name: 'Plano para você aprovar' })).toBeVisible()
  await expect(card.getByText('Gerar também a semana 4.')).toBeVisible()
  await expect(conversation(page).getByText('⏸ parado, esperando você')).toBeVisible()
  expect((await detail(request)).status).toBe('waiting-human')
})

test('aprovar libera a escrita: registrado com quem e quando, o assistente segue sozinho e o topo diz que está criando os worktrees', async ({ page, request }) => {
  await page.goto(`/works/${workId}`)
  const before = Date.now()
  await planCard(page).getByRole('button', { name: '✓ aprovar o plano' }).click()
  await expect(planCard(page)).toHaveCount(0)

  const d = await detail(request)
  expect(d.workPlan.status).toBe('accepted')
  expect(d.workPlan.approvedBy).toBeTruthy()
  expect(Date.parse(d.workPlan.approvedAt!)).toBeGreaterThanOrEqual(before - 1_000)
  // o assistente recebe a aprovação na conversa (sem você mandar outra mensagem)
  expect(d.session.messages.filter((m) => m.role === 'user').at(-1)?.text).toMatch(/^A pessoa aprovou o plano\. Agora sim: prepare os worktrees só dos repos do plano \(mastra, agents\)/)
  await expect(conversation(page).getByText(/A pessoa aprovou o plano/)).toBeVisible()

  // plano aprovado, worktrees ainda não criados
  await expect(page.getByText('O assistente está criando os worktrees dos repos do plano.')).toBeVisible()
  await expect(stage(page, 'Plano')).toContainText('aprovado por você')
  await expect(stage(page, 'Alterando')).toContainText('o assistente está criando os worktrees dos repos do plano')
  await oneCurrent(page, request, 'Alterando')

  // agora o assistente prepara os worktrees dos repos do plano e escreve neles
  const prep = await api<{ worktrees: { repo: string; path: string }[] }>(request, 'POST', `/api/works/${workId}/prepare`, { repos: ['mastra', 'agents'] })
  expect(prep.worktrees.map((w) => w.repo).sort()).toEqual(['agents', 'mastra'])
  const mastra = prep.worktrees.find((w) => w.repo === 'mastra')!
  const [inWorktree, inMain] = await act(request, [
    { tool: 'Edit', input: { file_path: join(mastra.path, RENDER), old_string: 'a', new_string: 'b' } },
    { tool: 'Edit', input: { file_path: join(sb.roots.mastra, RENDER), old_string: 'a', new_string: 'b' } },
  ])
  expect(inWorktree).toBeNull()
  expect(inMain).toMatch(/escrita fora dos worktrees do trabalho/)
})

// --- Alterações visíveis no topo --------------------------------------------------------

test('alterações no topo: worktrees com repo e branch, arquivos com novo/alterado, linhas e a frase, última alteração e o plano aprovado na tela', async ({ page, request }) => {
  await api(request, 'POST', `/api/__e2e/works/${workId}/operate`)
  await api(request, 'POST', `/api/__e2e/works/${workId}/edit`, { repo: 'mastra', path: NEW_FILE, append: 'notas do e2e\n' })
  await page.goto(`/works/${workId}`)

  const changes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Agora: testar com este trabalho' }) })
  await expect(changes).toBeVisible()
  const wt = (label: string) => changes.locator('li').filter({ has: page.getByText(label, { exact: true }) }).first()
  for (const label of ['nxtapp-vps', 'nxt-training-agents']) await expect(wt(label).getByText(branch, { exact: true })).toBeVisible()
  const file = (label: string, path: string) => wt(label).locator('li').filter({ hasText: path })
  const render = file('nxtapp-vps', 'nxt-lift-advanced-lesao-script/…/render.ts')
  await expect(render.getByText('alterado', { exact: true })).toBeVisible()
  await expect(render.getByText(/^\+\d+ −\d+$/)).toBeVisible()
  await expect(render.getByText(PLAN.files[0].note)).toBeVisible()
  await expect(file('nxtapp-vps', 'nxt-lift-advanced-lesao-script/NOTAS-e2e.md').getByText('novo', { exact: true })).toBeVisible()
  const skill = file('nxt-training-agents', 'nxt-lift-avancado-lesao/SKILL.md')
  await expect(skill.getByText('alterado', { exact: true })).toBeVisible()
  await expect(skill.getByText(PLAN.files[1].note)).toBeVisible()
  await expect(changes.getByText(/^última alteração /)).toBeVisible()

  await expect(stage(page, 'Plano')).toContainText(/aprovado por você · /)
  await expect(stage(page, 'Alterando')).toContainText('2 worktrees criados · 3 arquivos alterados')

  // o link abre o plano aprovado na própria tela
  await changes.getByRole('button', { name: /^plano aprovado .* ↓$/ }).click()
  const approved = page.locator('#plano-aprovado')
  await expect(approved).toHaveAttribute('open', '')
  await expect(approved.getByText(PLAN.change[0])).toBeVisible()
  await expect(approved.getByText(/^plano aprovado por /)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/works/${workId}$`))
  await oneCurrent(page, request, 'Testar')
})

// --- Testar com este trabalho -----------------------------------------------------------

test('item cobrado no "Pronto para validar" com as datas e o atalho; validar sem o teste é recusado', async ({ page, request }) => {
  await page.goto(`/works/${workId}`)
  const item = readyItem(page)
  await expect(item.getByText(/^última alteração \d{2}\/\d{2},? \d{2}:\d{2} · você ainda não testou com este trabalho$/)).toBeVisible()
  await expect(item.getByRole('link', { name: 'testar com este trabalho →' })).toHaveAttribute('href', `/products/weight-training?tab=testar&work=${workId}`)
  await expect(page.getByText(/Você ainda não testou com este trabalho\. O “Pronto para validar” só fecha com um teste seu depois da última alteração\./)).toBeVisible()
  await expect(stage(page, 'Testar')).toContainText('falta você testar com este trabalho depois da última alteração')

  // validar: travado na tela com o motivo e recusado pela API
  await expect(page.getByText('não dá para validar ainda: falta testar com este trabalho depois da última alteração')).toBeVisible()
  await expect(page.getByRole('button', { name: /validar → pronto p\/ produção/ })).toBeDisabled()
  const r = await request.post(`${API}/api/works/${workId}/validate`)
  expect(r.status()).toBe(409)
  expect(((await r.json()) as { error: string }).error).toMatch(/falta testar com este trabalho depois da última alteração/)
})

test('"testar com este trabalho" abre a tela Testar do produto já em no ar × este trabalho, com os cenários', async ({ page }) => {
  await page.goto(`/works/${workId}`)
  await page.getByRole('link', { name: '▶ testar com este trabalho' }).click()
  await expect(page).toHaveURL(new RegExp(`/products/weight-training\\?tab=testar&work=${workId}$`))
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Cenários: no ar \(main\)/ }) })
  await expect(card.getByRole('heading', { name: `Cenários: no ar (main) × trabalho ${workId}` })).toBeVisible()
  await expect(card.getByLabel('comparar com o trabalho')).toHaveValue(workId)
  for (const s of ['Avançado · lesão ativa no ombro · aquecimento + mobilidade', 'Avançado · 4x · sem lesão']) await expect(card.locator('tr', { hasText: s })).toBeVisible()
})

test('teste seu depois da última alteração marca o item; alteração nova desmarca e o topo avisa', async ({ page, request }) => {
  await humanTest(request)
  let d = await detail(request)
  expect(Date.parse(d.lastHumanTestAt!)).toBeGreaterThan(Date.parse(d.lastChangeAt!))
  await page.goto(`/works/${workId}`)
  const item = readyItem(page)
  await expect(item.locator('span').first()).toHaveText('✓')
  await expect(item.getByText(/ · seu último teste \d{2}\/\d{2},? \d{2}:\d{2}$/)).toBeVisible()
  await expect(item.getByRole('link', { name: 'testar com este trabalho →' })).toHaveCount(0)
  await expect(stage(page, 'Testar')).toContainText('testado por você depois da última alteração')

  // o assistente altera um arquivo do trabalho: o item volta a não feito
  await new Promise((r) => setTimeout(r, 1_100))
  await api(request, 'POST', `/api/__e2e/works/${workId}/edit`, { repo: 'agents', path: SKILL, append: '\n<!-- e2e: alteração depois do teste -->\n' })
  d = await detail(request)
  expect(d.ready.find((r) => r.id === 'tested')?.done).toBe(false)
  await page.reload()
  await expect(item.locator('span').first()).toHaveText('')
  await expect(item.getByText(/ · seu último teste \(.+\) é de antes dela$/)).toBeVisible()
  await expect(item.getByRole('link', { name: 'testar com este trabalho →' })).toBeVisible()
  await expect(page.getByText(/^Seu último teste \(.+\) é de antes da última alteração\./)).toBeVisible()
  await expect(stage(page, 'Testar')).toContainText('seu último teste é de antes da última alteração')
  expect((await request.post(`${API}/api/works/${workId}/validate`)).status()).toBe(409)
})

// --- Delegar tarefas mecânicas ------------------------------------------------------------

test('delegação na conversa: bloco fechado com o modelo e a tarefa, rodando → terminou com o tempo, resultado ao abrir; falhou; a conversa segue em Opus', async ({ page, request }) => {
  await page.goto(`/works/${workId}`)
  const chat = conversation(page)
  await expect(chat.getByLabel('modelo')).toHaveValue('opus')
  await act(request, [{ delegate: { id: 'toolu-e2e-verify', model: 'haiku', task: TASK, state: 'running' } }])
  const block = chat.getByRole('button', { name: new RegExp(`^▸ delegou para Haiku: ${TASK}`) })
  await expect(block).toBeVisible()
  await expect(block).toHaveAttribute('aria-expanded', 'false')
  await expect(block).toContainText('rodando')

  const RESULT = '3/3 scripts avançados passaram no pnpm verify'
  await act(request, [{ delegate: { id: 'toolu-e2e-verify', model: 'haiku', task: TASK, state: 'done', result: RESULT, durationMs: 42_000 } }])
  await expect(block).toContainText('✓ terminou · 42s')
  await expect(chat.getByRole('button', { name: /delegou para Haiku/ })).toHaveCount(1)
  await expect(chat.getByText(RESULT)).toHaveCount(0)
  await block.click()
  await expect(chat.getByRole('button', { name: /delegou para Haiku/ })).toHaveAttribute('aria-expanded', 'true')
  await expect(chat.getByText(RESULT)).toBeVisible()

  await act(request, [{ delegate: { id: 'toolu-e2e-patch', model: 'sonnet', task: 'aplicar o patch do RIR nos 3 geradores', state: 'failed', result: 'o arquivo do intermediário não tem o trecho', durationMs: 3_000 } }])
  await expect(chat.getByRole('button', { name: /delegou para Sonnet: aplicar o patch do RIR nos 3 geradores/ })).toContainText('✕ falhou · 3s')

  // a conversa não trocou de modelo (nem na tela, nem no reload)
  await expect(chat.getByLabel('modelo')).toHaveValue('opus')
  await page.reload()
  await expect(conversation(page).getByLabel('modelo')).toHaveValue('opus')
  await expect(conversation(page).getByRole('button', { name: new RegExp(`delegou para Haiku: ${TASK}`) })).toContainText('✓ terminou · 42s')
  expect((await detail(request)).session.model).toMatch(/opus/)
})

// --- Escrita fora dos repos do plano ------------------------------------------------------

test('plano aprovado só com nxtapp-vps: preparar nxt-training-agents é recusado e a escrita lá continua negada', async ({ request }) => {
  const id = (await api<{ id: string }>(request, 'POST', '/api/works', { text: 'e2e fluxo: só o script do avançado com lesão' })).id
  await api(request, 'POST', `/api/works/${id}/plan`, { ...PLAN, repos: [PLAN.repos[0]], files: [PLAN.files[0]] })
  await api(request, 'POST', `/api/works/${id}/plan/approve`)
  const r = await request.post(`${API}/api/works/${id}/prepare`, { data: { repos: ['mastra', 'agents'] } })
  expect(r.status()).toBe(409)
  expect(((await r.json()) as { error: string }).error).toMatch(/agents não está no plano aprovado/)
  const prep = await api<{ worktrees: { repo: string; path: string }[] }>(request, 'POST', `/api/works/${id}/prepare`, { repos: ['mastra'] })
  expect(prep.worktrees.map((w) => w.repo)).toEqual(['mastra'])
  const [agents, mastra] = await act(
    request,
    [
      { tool: 'Write', input: { file_path: join(sb.roots.agents, SKILL), content: 'x' } },
      { tool: 'Write', input: { file_path: join(prep.worktrees[0].path, NEW_FILE), content: 'x' } },
    ],
    id,
  )
  expect(agents).toMatch(/negado pelo guard/)
  expect(mastra).toBeNull()
})

// --- Celular (390 px) ---------------------------------------------------------------------

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('no celular (390 px) as 7 etapas aparecem uma embaixo da outra, sem cortar texto', async ({ page }) => {
    await page.goto(`/works/${workId}`)
    const items = stagesOf(page).locator('li')
    await expect(items).toHaveCount(7)
    const boxes = await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right })))
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].y, `etapa ${i + 1} embaixo da ${i}`).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 1)
      expect(Math.abs(boxes[i].x - boxes[0].x), `etapa ${i + 1} alinhada`).toBeLessThanOrEqual(10)
    }
    for (const b of boxes) expect(b.right).toBeLessThanOrEqual(390)
    // nenhum texto cortado: nada transborda a própria caixa nem a janela
    const clipped = await stagesOf(page).evaluate((root) =>
      Array.from(root.querySelectorAll<HTMLElement>('li, li *'))
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > window.innerWidth)
        .map((el) => `${el.tagName.toLowerCase()} "${el.innerText.slice(0, 40)}"`),
    )
    expect(clipped).toEqual([])
    for (const label of STAGES) await expect(stagesOf(page).getByText(label, { exact: true })).toBeVisible()
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }))
    expect(m.doc).toBeLessThanOrEqual(m.win)
  })
})

test.afterAll(async ({ request }) => {
  // nenhuma escrita nas mains reais dos repos NXT
  const r = await api<{ changed: string[] }>(request, 'GET', '/api/__e2e/mains')
  expect(r.changed).toEqual([])
})
