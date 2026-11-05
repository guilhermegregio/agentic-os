// Fluxo ponta a ponta (T07): pedir ajuste → trabalho criado (guard nega deploy e escrita
// na main) → worktrees → gerar cenários no ar × trabalho → piorou/pedir correção → cards
// → aba "Testar e comparar" do Produto (+ cenário, gerar todos, pares e veredito) → cards
// → feedback → enviar ao agent → rerun do topo comparando → validar → "Pronto para
// produção" no Início → pareamento das perguntas → checagens técnicas com drift.
// As mains REAIS dos repos NXT não podem mudar (conferido no fim).
import { expect, test, type APIRequestContext } from '@playwright/test'

const API = `http://127.0.0.1:${process.env.NXTAG_E2E_API_PORT ?? 4767}`
const ASK = 'na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento'
const SCENARIOS = ['Avançado · lesão ativa no ombro · aquecimento + mobilidade', 'Avançado · joelho com dor · 5x']

test.describe.configure({ mode: 'serial' })

let workId = ''

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const api = async <T>(request: APIRequestContext, method: 'GET' | 'POST', path: string, data?: unknown): Promise<T> => {
  const r = method === 'GET' ? await request.get(`${API}${path}`) : await request.post(`${API}${path}`, { data: data ?? {} })
  expect(r.ok(), `${method} ${path} → ${r.status()} ${await r.text()}`).toBeTruthy()
  return (await r.json()) as T
}

/** Plano do trabalho mandado (como o operador faz) e aprovado (como a pessoa faz): sem isso o app não prepara. */
const approvePlan = async (request: APIRequestContext, id: string, repos: string[]) => {
  await api(request, 'POST', `/api/works/${id}/plan`, {
    change: ['O avançado com lesão de ombro deixa de receber desenvolvimento na semana 3.'],
    why: 'O desenvolvimento força o ombro com lesão.',
    repos: repos.map((repo) => ({ repo, why: 'onde a regra do treino mora' })),
    files: [],
    test: ['Gerar os cenários no ar × neste trabalho.'],
  })
  await api(request, 'POST', `/api/works/${id}/plan/approve`)
}

/**
 * A pessoa testa com este trabalho: um cenário no ar × trabalho gerado sem o token do
 * assistente (conta como teste seu). Sem isso, depois da última alteração, o app não deixa validar.
 */
const humanTest = async (request: APIRequestContext, id: string) => {
  await new Promise((r) => setTimeout(r, 1_100)) // o commit do operate conta até o fim do segundo dele
  await api(request, 'POST', '/api/lab/runs?wait=1', {
    target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
    source: { kind: 'worktree', workId: id },
    input: { product: 'weight-training', anamnese: {}, semana: 3 },
    batch: { scenarios: ['wt-adv-ombro'], semanas: [3], compareWithMain: true },
  })
}

test('pedir ajuste cria o trabalho e o guard nega deploy e escrita na main', async ({ page }) => {
  await page.goto('/')
  // legenda (com os ícones do Shell) e o aviso do guard, em qualquer tela
  await expect(page.getByText(/no ar = main · .*em andamento = worktree/)).toBeVisible()
  await expect(page.getByText(/deploy bloqueado — só\s*wtree/)).toBeVisible()

  await page.getByRole('button', { name: '💬 pedir ajuste' }).first().click()
  await page.getByPlaceholder(/Ex\.: na musculação/).fill(ASK)
  await page.getByRole('button', { name: 'abrir trabalho →' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  workId = page.url().split('/').pop()!

  await expect(page.getByText(ASK).first()).toBeVisible()
  await expect(page.getByText('Musculação').first()).toBeVisible()
  // as tentativas do operador falso passaram pelo guard real
  const denied = page.getByText(/negado pelo guard de deploy/)
  await expect(denied.first()).toBeVisible()
  await expect(page.getByText(/`make deploy-mastra`/).first()).toBeVisible()
  await expect(page.getByText(/`git push`/).first()).toBeVisible()
  await expect(page.getByText(/escrita na main de um repo NXT/).first()).toBeVisible()
})

test('operador prepara os worktrees só nos repos tocados e o trabalho chega em "Sua validação"', async ({ page, request }) => {
  // o operador de verdade faz isso pela API (é o que o system prompt manda)
  await approvePlan(request, workId, ['agents', 'mastra'])
  const prep = await api<{ worktrees: { repo: string; path: string }[] }>(request, 'POST', `/api/works/${workId}/prepare`, { repos: ['agents', 'mastra'] })
  expect(prep.worktrees.map((w) => w.repo).sort()).toEqual(['agents', 'mastra'])
  await api(request, 'POST', `/api/__e2e/works/${workId}/operate`)
  // sem um teste seu depois da última alteração, validar é recusado com o motivo
  const refused = await request.post(`${API}/api/works/${workId}/validate`)
  expect(refused.status()).toBe(409)
  expect(((await refused.json()) as { error: string }).error).toMatch(/falta testar com este trabalho depois da última alteração/)
  await humanTest(request, workId)

  await page.goto(`/works/${workId}`)
  await expect(page.getByText('Sua validação').first()).toBeVisible()
  await expect(page.getByText(/tentativa\(s\) negada\(s\) pelo guard/)).toBeVisible()
  // detalhe: as 7 etapas do contrato (fluxo do trabalho), pedido, o que muda, checklist, conversa e detalhes técnicos recolhidos
  const stages = page.getByRole('region', { name: 'etapas do trabalho' })
  for (const step of ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar']) await expect(stages.getByText(step, { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText(ASK).first()).toBeVisible()
  await expect(page.getByText(/o que muda/i).first()).toBeVisible()
  await expect(page.getByText(/Pronto para validar · 6\/6/)).toBeVisible()
  await expect(page.getByText(/Entendi o pedido/).first()).toBeVisible()
  // detalhes técnicos (worktrees, diff, tasks) recolhidos por padrão
  const tech = page.getByRole('button', { name: /Detalhes técnicos/ })
  await expect(tech).toContainText('▸')
  await tech.click()
  await expect(tech).toContainText('▾')
})

test('Início: "Precisa de você" com a pergunta do operador e o trabalho em validação', async ({ page, request }) => {
  await api(request, 'POST', '/api/works', { text: 'Força para corredores: quem tem lesão no joelho curada deveria fazer pliometria?' })
  await page.goto('/')
  const need = page.locator('div, section').filter({ has: page.getByText(/^Precisa de você · 2$/) }).last()
  await expect(need).toBeVisible()
  // a frase é o que falta, derivada do passo/checklist — não a última fala crua do operador
  await expect(need.getByText(/^O assistente pergunta: .*tiro o desenvolvimento de vez ou só reduzo a carga\?$/)).toBeVisible()
  const mine = need.getByRole('link').filter({ hasText: workId })
  await expect(mine.getByText(/^Pronto para você validar: checklist 6\/6 · /)).toBeVisible()
  await expect(mine.getByText('Sua validação').first()).toBeVisible()
  await expect(need.getByText(/Entendi o pedido|Seguindo dentro do worktree/)).toHaveCount(0)
})

test('Testar: no ar × trabalho por cenário, com piorou e pedir correção', async ({ page, request }) => {
  // formulário guiado pelas perguntas do produto
  await page.goto('/lab?product=strength-runners')
  await expect(page.getByText('Respostas da anamnese · Força para Corredores')).toBeVisible()
  await expect(page.getByText(/Qual seu foco como corredor\?/).first()).toBeVisible()
  await page.getByRole('button', { name: /Musculação/ }).last().click()
  await expect(page.getByText('Respostas da anamnese · Musculação')).toBeVisible()
  await expect(page.getByText(/Qual seu foco como corredor\?/)).toHaveCount(0)

  await page.goto('/lab?product=weight-training')
  // o form reseta gerador/versão quando o produto termina de carregar: espera os cenários
  await expect(page.getByRole('button', { name: SCENARIOS[0] })).toBeVisible()
  const [gerador, versao] = [page.locator('select').nth(0), page.locator('select').nth(1)]

  // Mastra local indisponível (o sandbox não tem .env): erro claro e nenhum run "ok" a mais
  const okBefore = (await api<{ status: string }[]>(request, 'GET', '/api/runs')).filter((r) => r.status === 'ok').length
  await page.waitForLoadState('networkidle')
  await gerador.selectOption('generate-microcycle-weight-training-free')
  await expect(gerador).toHaveValue('generate-microcycle-weight-training-free')
  await page.getByRole('button', { name: 'gerar treino' }).click()
  await expect(page.getByText(/Mastra local indisponível.*OPENROUTER_API_KEY/).first()).toBeVisible()
  expect((await api<{ status: string }[]>(request, 'GET', '/api/runs')).filter((r) => r.status === 'ok').length).toBe(okBefore)

  // Determinístico (T08): o Lab reaplica gerador/versão padrão num efeito quando catálogo e
  // produto terminam de carregar; se esse efeito cai logo depois do `selectOption` (máquina
  // carregada), a escolha volta. Espera a rede assentar e só segue quando os dois selects
  // seguram o valor escolhido.
  await page.waitForLoadState('networkidle')
  await expect(async () => {
    await gerador.selectOption('nxt-lift-advanced-lesao-script')
    await versao.selectOption(workId)
    await expect(gerador).toHaveValue('nxt-lift-advanced-lesao-script', { timeout: 1_000 })
    await expect(versao).toHaveValue(workId, { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await expect(gerador).toHaveValue('nxt-lift-advanced-lesao-script')
  await page.getByRole('button', { name: 'no ar × trabalho' }).click()
  // só os dois cenários do avançado com lesão
  for (const row of await page.locator('div.flex.items-center.gap-2:has(> input[type=checkbox])').all()) {
    const label = (await row.locator('button').innerText()).trim()
    const box = row.locator('input[type=checkbox]')
    if (SCENARIOS.includes(label) !== (await box.isChecked())) await box.click()
  }
  await page.getByRole('button', { name: 'S3', exact: true }).click()
  await page.getByRole('button', { name: /^gerar 4 treinos$/ }).click()

  const table = page.locator('table').filter({ hasText: SCENARIOS[0] })
  await expect(table).toBeVisible({ timeout: 120_000 })
  for (const s of SCENARIOS) await expect(table.locator('tr', { hasText: s }).getByText('▼ piorou')).toBeVisible({ timeout: 120_000 })
  await expect(table.getByRole('button', { name: 'pedir correção' }).first()).toBeVisible()
})

test('Produto · Testar e comparar: + cenário, gerar todos e veredito por cenário', async ({ page }) => {
  const NEW = 'Avançado · 3x · sem lesão (e2e)'
  await page.goto('/products/weight-training?tab=testar')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Cenários: no ar \(main\)/ }) })
  // os pares que o Lab já gerou (S3) aparecem antes de qualquer clique
  await expect(card.getByText(`Cenários: no ar (main) × trabalho ${workId}`)).toBeVisible()
  await expect(card.locator('tr', { hasText: SCENARIOS[0] }).getByText('▼ piorou')).toBeVisible({ timeout: 60_000 })

  // "+ cenário": salva um preset com as respostas guiadas pelas perguntas e entra na lista
  await card.getByRole('button', { name: '+ cenário' }).click()
  await card.getByLabel('partir das respostas de').selectOption({ label: 'Avançado · 4x · sem lesão' })
  await card.getByLabel('nome do cenário').fill(NEW)
  await card.getByRole('button', { name: 'salvar cenário' }).click()
  await expect(card.locator('tr', { hasText: NEW })).toBeVisible()

  // "gerar todos": cada cenário no script do seu ramo, no ar × trabalho
  await expect(card.getByLabel('comparar com o trabalho')).toHaveValue(workId)
  await card.getByRole('button', { name: 'gerar todos (main + trabalho)' }).click()
  await expect(card.getByRole('status')).toContainText(/16 treino\(s\) gerando · .*nxt-lift-advanced-lesao-script/)
  await expect(card.getByRole('button', { name: 'gerar todos (main + trabalho)' })).toBeEnabled({ timeout: 170_000 })
  const row = (label: string) => card.locator('tr', { hasText: label })
  for (const s of SCENARIOS) await expect(row(s).getByText('▼ piorou')).toBeVisible()
  for (const s of ['Iniciante · 3x · 45-60 min', 'Avançado · 4x · sem lesão', NEW]) await expect(row(s).getByText('= igual')).toBeVisible()
  await expect(card.locator('tbody tr').getByText(/gerando…|falhou/)).toHaveCount(0)
  await expect(card.getByText('2 piorou', { exact: true })).toBeVisible()

  // pedir correção a partir do cenário que piorou: o assistente abre com o contexto
  await row(SCENARIOS[0]).getByRole('button', { name: 'pedir correção' }).click()
  const dialog = page.locator('aside').filter({ has: page.getByPlaceholder(/Ex\.: na musculação/) })
  await expect(dialog.getByPlaceholder(/Ex\.: na musculação/)).toHaveValue(new RegExp(`O cenário “${escapeRe(SCENARIOS[0])}” piorou no ${workId}: no ar \\d+% → trabalho \\d+%`))
  await dialog.getByRole('button', { name: 'cancelar' }).click()
})

test('Run: cards do app por dia, markdown, feedback enviado ao agent e rerun do topo comparando', async ({ page, request }) => {
  const runs = await api<{ id: string; scenarioId?: string; source: { kind: string }; status: string }[]>(request, 'GET', `/api/runs?workId=${workId}`)
  const run = runs.find((r) => r.scenarioId === 'wt-adv-ombro' && r.status === 'ok')!
  expect(run, 'run do trabalho no cenário do ombro').toBeTruthy()

  await page.goto(`/runs/${run.id}`)
  const days = page.getByRole('tablist', { name: 'dias' }).getByRole('tab')
  await expect(days.first()).toBeVisible()
  expect(await days.count()).toBe(4)
  await expect(page.locator('.phone-frame').first()).toBeVisible()
  await expect(page.getByText('markdown do dia')).toBeVisible()
  // validação automática: grader da skill + formato dos cards
  await expect(page.getByText(/grade_runs\.py/).first()).toBeVisible()

  await page.getByPlaceholder('Impressão geral do run…').fill('RIR alto demais na intensificação; e o ombro ainda pega desenvolvimento.')
  await page.getByRole('button', { name: 'enviar ao agent →' }).click()
  await expect(page.getByRole('status').filter({ hasText: new RegExp(workId) })).toBeVisible()

  // a conversa do trabalho recebeu o run, as verificações e o feedback
  const detail = await api<{ session: { messages: { role: string; text: string }[] } }>(request, 'GET', `/api/works/${workId}`)
  const sent = detail.session.messages.find((m) => m.role === 'user' && m.text.includes(`Feedback do run ${run.id}`))
  expect(sent?.text).toContain('RIR alto demais')

  // rerun (mesma seed) do cabeçalho: run novo já comparando com este
  await page.getByRole('button', { name: '↻ rerun (mesma seed)' }).first().click()
  await expect(page).toHaveURL(new RegExp(`/runs/(?!${run.id})[\\w-]+\\?compare=${run.id}$`), { timeout: 120_000 })
  await expect(page.getByLabel('comparar com')).toHaveValue(run.id)
  await expect(page.getByText(`+ ${run.id}`).first()).toBeVisible()
  await expect(page.getByRole('button', { name: '✕ fechar comparação' })).toBeVisible()
})

test('validar leva a "Pronto para produção" no Início, sem ação de merge ou deploy', async ({ page }) => {
  await page.goto(`/works/${workId}`)
  await page.getByRole('button', { name: /validar → pronto p\/ produção/ }).click()
  await expect(page.getByText('Pronto p/ produção').first()).toBeVisible()

  await page.goto('/')
  const ship = page.locator('section, div').filter({ has: page.getByRole('heading', { name: /Pronto para produção · 1/ }) }).last()
  await expect(ship).toBeVisible()
  await expect(ship.getByText(workId).first()).toBeVisible()
  await expect(ship.getByText(/1º Mergear nxtag\//)).toBeVisible()
  await expect(ship.getByRole('button', { name: 'marcar como no ar' })).toBeVisible()
  // só ver o roteiro e marcar como no ar — nenhuma ação que faça merge ou deploy
  expect((await ship.getByRole('button').allInnerTexts()).map((t) => t.trim())).toEqual(['ver roteiro de merge', 'marcar como no ar'])

  // lista de Trabalhos: passo de 1 a 7 e filtro "pronto p/ produção"
  await page.goto('/works')
  await page.getByRole('button', { name: /^pronto p\/ produção \(1\)$/ }).click()
  await expect(page.locator('tr', { hasText: workId }).getByText('6/7').filter({ visible: true })).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.goto('/')

  // marcar como no ar antes do merge é recusado dizendo o repo
  await ship.getByRole('button', { name: 'marcar como no ar' }).click()
  await expect(page.getByText(/falta mergear .* na main de/).first()).toBeVisible()
})

test('Perguntas do produto mostram o pareamento (preferência desencontrada da fixture)', async ({ page }) => {
  await page.goto('/products/strength-runners')
  const row = page.locator('tr', { hasText: 'Qual seu objetivo principal?' })
  await expect(row).toBeVisible()
  await expect(row.getByText(/Opções diferentes · faltam performance, endurance · sobram hypertrophy, max-strength/)).toBeVisible()
  const focus = page.locator('tr', { hasText: 'Qual seu foco como corredor?' })
  await expect(focus.getByText(/mostra o código cru/)).toBeVisible()
  await expect(page.locator('tr', { hasText: 'pliometryExperience' }).getByText('Não aparece — o aluno não consegue alterar depois')).toBeVisible()

  await page.getByText('só problemas').click()
  await expect(page.locator('tr', { hasText: 'Qual seu nível de experiência?' })).toHaveCount(0)

  // pedir ajuste a partir de uma pergunta: a conversa abre com produto e pergunta preenchidos
  await row.click()
  await page.getByRole('button', { name: 'pedir ajuste nesta pergunta →' }).click()
  const dialog = page.locator('aside').filter({ has: page.getByPlaceholder(/Ex\.: na musculação/) })
  await expect(dialog.getByText(/Força para Corredores/).first()).toBeVisible()
  await expect(dialog.getByText(/trainingGoal|Qual seu objetivo principal\?/).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'cancelar' }).click()
})

test('Como o treino é gerado: passos em ordem, workflows, simulação e add-on desligado', async ({ page }) => {
  await page.goto('/products/weight-training?tab=fluxo')
  await expect(page.getByText(/generate-microcycle-weight-training/).first()).toBeVisible()
  await expect(page.getByText(/disparado por .*04-microcycle-generate/)).toBeVisible()
  const sim = page.locator('select').filter({ has: page.locator('option', { hasText: 'Avançado · lesão ativa no ombro' }) })
  await sim.selectOption({ label: 'Avançado · lesão ativa no ombro · aquecimento + mobilidade' })
  const path = page.locator('div').filter({ has: page.getByText('caminho', { exact: true }) }).last()
  for (const step of ['parse-anamnese', 'nxt-lift-advanced-lesao-script', 'aplicar-warmup-script', 'aplicar-mobility-script', 'to-json', 'persist']) await expect(path.getByText(step).first()).toBeVisible()
  await sim.selectOption({ label: 'Avançado · 4x · sem lesão' })
  await expect(page.getByText('desligado neste cenário').first()).toBeVisible()
})

test('Qualidade: skills com base, último, variação, tendência e casos falhando; promover só dentro de um trabalho', async ({ page }) => {
  await page.goto('/quality')
  await expect(page.getByText('Skills · base × último')).toBeVisible()
  for (const th of ['base', 'último', 'Δ', 'tendência', 'falhando']) await expect(page.locator('th', { hasText: th }).first()).toBeVisible()
  await expect(page.getByText('nxt-lift-iniciante').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'promover' }).first()).toBeDisabled()
})

test('checagens técnicas mostram o drift', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /checagens técnicas/ }).click()
  await expect(page).toHaveURL(/\/sync/)
  const prefs = page.getByRole('button', { name: /preferences-vocab/ })
  await expect(prefs).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/Desencontradas — Força para Corredores: trainingGoal, primaryFocus/)).toBeVisible()
  await expect(page.getByText(/com problema/).first()).toBeVisible()
})

test.afterAll(async ({ request }) => {
  // nenhuma escrita nas mains reais dos repos NXT durante a suíte
  const r = await api<{ changed: string[] }>(request, 'GET', '/api/__e2e/mains')
  expect(r.changed).toEqual([])
})
