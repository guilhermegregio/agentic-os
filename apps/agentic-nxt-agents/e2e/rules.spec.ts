// Regras e templates (plano agentic-nxt-regras-e-templates, T08), na sandbox com o
// operador falso: Regras (divergência plantada célula a célula, nome fora da lista curada,
// "só divergências", gerador sem fonte única e "consolidar regras", alinhar), "mudar
// regras" (sem vídeo, nome fora da lista, S6 do intermediário, resumo e trabalho), anexos
// (aceitos, limites, xlsx com entidade), produto novo só por prompt, Lab (restrições e
// custo), ciclo completo + tela Ciclo e o símbolo único `—`.
//
// A "main" da sandbox só muda uma vez, no `beforeAll` (fonte única, script e catálogo
// plantados pelo server, como fixture); depois disso nenhum fluxo pode mexer nela. As mains REAIS
// dos repos NXT também não (conferido no fim).
//
// Permissões (token de leitura, sem `anexos:enviar`) ficam no `rules-access.spec.ts`, no
// servidor com acesso.
import { execFileSync } from 'node:child_process'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
// gerador de xlsx de teste do nxt-domain (não exportado pelo pacote: só para testes)
// eslint-disable-next-line @nx/enforce-module-boundaries
import { buildXlsx, sheetXml } from '../../../packages/nxt-domain/src/attachments/test-zip.js'
import { sandboxPaths } from './sandbox.js'

const API = `http://127.0.0.1:${process.env.NXTAG_E2E_API_PORT ?? 4767}`
const sb = sandboxPaths()
const OUTSIDE_NAME = 'supino reto com barra'
const NO_SOURCE = 'ainda sem fonte única: mostrando o script, que é o que gera o treino'

test.describe.configure({ mode: 'serial' })

const api = async <T>(request: APIRequestContext, method: 'GET' | 'POST', path: string, data?: unknown): Promise<T> => {
  const r = method === 'GET' ? await request.get(`${API}${path}`) : await request.post(`${API}${path}`, { data: data ?? {} })
  expect(r.ok(), `${method} ${path} → ${r.status()} ${await r.text()}`).toBeTruthy()
  return (await r.json()) as T
}

/** HEAD da `main` + `git status` de cada "main" do sandbox (worktrees de trabalho não contam). */
const sandboxMains = () =>
  Object.fromEntries(
    (['app', 'mastra', 'agents'] as const).map((k) => {
      const g = (...a: string[]) => execFileSync('git', ['--no-optional-locks', '-C', sb.roots[k], ...a], { encoding: 'utf8' }).trim()
      return [k, `${g('rev-parse', 'main')} ${g('branch', '--show-current')}\n${g('status', '--porcelain')}`]
    }),
  )
let mainsAfterPlant: Record<string, string> = {}
const expectMainsIntact = () => expect(sandboxMains(), 'a main do sandbox não muda').toEqual(mainsAfterPlant)

const workIdOf = (page: Page) => page.url().split('/').pop()!.split('?')[0]
type WorkLite = { id: string; kind?: string; rules?: { mode: string; generator: string; changes: unknown[]; checklist: { copy: string; repo: string; path: string }[] }; attachments?: { name: string; size: number }[]; worktrees: { repo: string }[]; request?: { text: string } }

const rulesUrl = (product: string, gen: string) => `/products/${product}?tab=regras&gen=${gen}`

/** Nenhuma célula de tabela ou valor de lista com "!" ou "·" sozinho (ausente é sempre —). */
async function onlyDashForAbsent(page: Page, where: string) {
  await expect(page.getByText('carregando…')).toHaveCount(0)
  const texts = await page.locator('main td, main dd, td, dd').allInnerTexts()
  const bad = texts.map((t) => t.trim()).filter((t) => t === '!' || t === '·' || t === '·')
  expect(bad, `${where}: célula de ausente com símbolo que não é —`).toEqual([])
}

test.beforeAll(async ({ request }) => {
  // divergência plantada nas "mains" do sandbox: fonte única do avançado (5 séries no B da
  // S4 e um nome fora da lista curada num split) e o script com 4
  await api(request, 'POST', '/api/__e2e/plant-rules')
  mainsAfterPlant = sandboxMains()
})

test.afterAll(async ({ request }) => {
  expectMainsIntact()
  // nenhuma escrita nas mains reais dos repos NXT durante a suíte
  const r = await api<{ changed: string[] }>(request, 'GET', '/api/__e2e/mains')
  expect(r.changed).toEqual([])
})

test('Regras do avançado: fonte única, célula divergente "script: 4" com os selos da linha e nome fora da lista curada', async ({ page }) => {
  await page.goto(rulesUrl('weight-training', 'nxt-lift-avancado'))
  await expect(page.getByRole('note')).toContainText('regras da fonte única do gerador (nxt-training-agents/skills/nxt-lift-avancado/rules.json)')
  const nav = page.locator('nav').filter({ hasText: 'Periodização' }).last()
  for (const s of ['Tiers', 'Exercícios', 'Splits', 'Periodização', 'Restrições']) await expect(nav.getByRole('link', { name: new RegExp(`^${s}`) })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Lesões' })).toHaveCount(0)

  // periodização: 6 semanas, a S4 com a célula do tier B marcada "script: 4"
  const period = page.locator('#periodizacao')
  await expect(period.getByText('Periodização · 6 semanas')).toBeVisible()
  const s4 = period.locator('tbody tr').filter({ has: page.getByText('S4', { exact: true }) })
  await expect(s4.getByText('script: 4', { exact: true })).toBeVisible()
  await expect(s4.getByText(/1 célula\(s\) com cópia divergente/)).toBeVisible()
  // selos das cópias que se aplicam à periodização (skill, script, lesão), nunca vídeo ou n8n
  const heads = (await period.locator('thead th').allInnerTexts()).map((t) => t.trim().toLowerCase())
  expect(heads).toEqual(expect.arrayContaining(['skill', 'script', 'lesão']))
  expect(heads).not.toContain('n8n')

  // topo: contagem das regras com cópia divergente e dos nomes fora da lista curada
  await expect(page.getByText(/^\d+ regras com cópia divergente$/)).toBeVisible()
  await expect(page.getByText(/^\d+ nomes fora da lista curada$/)).toBeVisible()

  // split com o nome escrito diferente: marcado, contado como divergência, nunca sinônimo
  const splits = page.locator('#splits')
  await expect(splits.getByText(/\d+ divergente\(s\)/).first()).toBeVisible()
  const split = splits.getByRole('button', { expanded: false }).filter({ hasText: /fora da lista curada/ }).first()
  await split.click()
  await expect(splits.getByText(/nomes fora da lista curada — contam como divergência, nunca como sinônimo/)).toBeVisible()
  await expect(splits.locator('li', { hasText: OUTSIDE_NAME }).getByText('fora da lista curada')).toBeVisible()

  // exercício no script e fora da skill: skill —, script ✓ (contado entre as divergentes)
  const ex = page.locator('#exercicios')
  await expect(ex.getByText(/\d+ divergente\(s\)/).first()).toBeVisible()
})

test('"só divergências": cada seção só com as regras divergentes; sem divergência, "nenhuma divergência"', async ({ page }) => {
  await page.goto(rulesUrl('weight-training', 'nxt-lift-avancado'))
  const ex = page.locator('#exercicios')
  const total = Number((await ex.getByText(/^\d+ de \d+$/).innerText()).split(' de ')[1])
  await page.getByLabel('só divergências').check()
  // exercícios: o "N de M" passa a ser o número de divergentes da seção
  const badge = ex.getByText(/^\d+ divergente\(s\)$/)
  const diverging = (await badge.count()) ? Number((await badge.innerText()).split(' ')[0]) : 0
  await expect(ex.getByText(`${diverging} de ${total}`, { exact: true })).toBeVisible()
  // a S4 (divergente) continua; seção sem divergência mostra "nenhuma divergência"
  await expect(page.locator('#periodizacao').getByText('script: 4', { exact: true })).toBeVisible()
  let empties = 0
  for (const id of ['tiers', 'exercicios', 'periodizacao', 'restricoes']) {
    const sec = page.locator(`#${id}`)
    if (!(await sec.count()) || (await sec.getByText(/divergente\(s\)/).count())) continue
    await expect(sec.getByText('nenhuma divergência')).toBeVisible()
    empties++
  }
  test.info().annotations.push({ type: 'só divergências', description: `${diverging} de ${total} exercícios; ${empties} seção(ões) com "nenhuma divergência"` })
  await page.getByLabel('só divergências').uncheck()
  await expect(ex.getByText(`${total} de ${total}`, { exact: true })).toBeVisible()
})

test('cada gerador com as próprias regras: semanas, Lesões só no -lesao, Força p/ Corredores 2 ou 3 dias, Corrida pela data da prova', async ({ page }) => {
  for (const [gen, n] of [['nxt-lift-iniciante', 6], ['nxt-lift-intermediario', 5], ['nxt-lift-avancado', 6]] as const) {
    await page.goto(rulesUrl('weight-training', gen))
    await expect(page.locator('#periodizacao').getByText(`Periodização · ${n} semanas`)).toBeVisible()
    await expect(page.locator('#periodizacao tbody tr')).toHaveCount(n)
  }
  // iniciante × iniciante com lesão: só o -lesao tem a seção Lesões, com livre/adaptar/bloqueado
  await page.goto(rulesUrl('weight-training', 'nxt-lift-iniciante'))
  await expect(page.locator('#lesoes')).toHaveCount(0)
  await page.getByRole('button', { name: 'iniciante com lesão', exact: true }).click()
  await expect(page).toHaveURL(/gen=nxt-lift-iniciante-lesao/)
  const inj = page.locator('#lesoes')
  await expect(inj.getByText('Lesões · status por região')).toBeVisible()
  for (const st of [/✅ \d+ livre/, /⚠ \d+ adaptar/, /🚫 \d+ bloqueado/]) await expect(inj.getByText(st).first()).toBeVisible()

  // Força para Corredores: restrições só com o que está na regra (2 ou 3 dias)
  await page.goto('/products/strength-runners?tab=regras')
  const restr = page.locator('#restricoes')
  await expect(restr.locator('dt', { hasText: 'dias por semana' }).locator('xpath=following-sibling::dd')).toHaveText('2 ou 3')
  await expect(restr.getByText('Só o que está na regra do gerador; o que ela não declara aparece como —.')).toBeVisible()

  // Corrida: métodos com zona e prioridade por limitante, templates limitante × objetivo, semanas pela prova
  await page.goto('/products/running?tab=regras')
  await expect(page.locator('#metodos').getByText(/^Métodos · \d+$/)).toBeVisible()
  await expect(page.locator('#metodos').getByText(/P1|P2|P3/).first()).toBeVisible()
  await expect(page.locator('#templates').getByText('Templates · limitante × objetivo')).toBeVisible()
  await expect(page.getByText('Periodização · conforme a data da prova')).toBeVisible()
  await expect(page.getByText('Semanas: conforme a data da prova.')).toBeVisible()
})

test('gerador sem fonte única: aviso do script e "consolidar regras" abre trabalho, sem mudar a main', async ({ page, request }) => {
  await page.goto(rulesUrl('weight-training', 'nxt-lift-iniciante'))
  await expect(page.getByRole('note')).toContainText(NO_SOURCE)
  await page.getByRole('button', { name: 'consolidar regras' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  const id = workIdOf(page)
  await expect(page.getByText('Regras · consolidar regras').first()).toBeVisible()
  const w = await api<WorkLite>(request, 'GET', `/api/works/${id}`)
  expect(w.rules).toMatchObject({ mode: 'consolidar', generator: 'nxt-lift-iniciante' })
  // a fonte única entra no checklist (a criar no worktree), nunca na main
  expect(w.rules!.checklist.some((c) => c.path === 'skills/nxt-lift-iniciante/rules.json')).toBeTruthy()
  expectMainsIntact()
})

test('"abrir trabalho para alinhar" na S4 divergente: trabalho com a regra e as cópias, main intacta', async ({ page, request }) => {
  await page.goto(rulesUrl('weight-training', 'nxt-lift-avancado'))
  const s4 = page.locator('#periodizacao tbody tr').filter({ has: page.getByText('S4', { exact: true }) })
  await s4.getByRole('button', { name: 'abrir trabalho para alinhar' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  const w = await api<WorkLite>(request, 'GET', `/api/works/${workIdOf(page)}`)
  expect(w.rules).toMatchObject({ mode: 'alinhar', generator: 'nxt-lift-avancado' })
  expect(w.rules!.checklist.length).toBeGreaterThan(0)
  await expect(page.getByText('Regras · alinhar divergência').first()).toBeVisible()
  expectMainsIntact()
})

test('mudar regras do intermediário: sem vídeo, nome fora da lista e S6 recusados, resumo "ainda não está no ar" e trabalho sem tocar a main', async ({ page, request }) => {
  const rules = await api<{ generator: { exercises: { name: string }[] } }>(request, 'GET', '/api/products/weight-training/rules?generator=nxt-lift-intermediario')
  const inList = new Set(rules.generator.exercises.map((e) => e.name))
  const catalog = await api<{ name: string; video: string | null }[]>(request, 'GET', '/api/catalog/exercises')
  // plantado no catálogo do sandbox (o real tem vídeo em todos)
  const noVideo = catalog.find((c) => c.name === 'Swing com Kettlebell' && !c.video && !inList.has(c.name))
  expect(noVideo, 'catálogo do sandbox com "Swing com Kettlebell" sem vídeo').toBeTruthy()
  const already = catalog.find((c) => inList.has(c.name))!

  await page.goto(rulesUrl('weight-training', 'nxt-lift-intermediario'))
  await page.getByRole('button', { name: '✎ mudar regras' }).click()
  await expect(page).toHaveURL(/\/products\/weight-training\/rules\/edit\?gen=nxt-lift-intermediario/)
  await expect(page.getByRole('heading', { name: /Mudar regras · .*intermediário/ })).toBeVisible()
  const field = page.getByPlaceholder(/digite 2 letras/)

  // já está na lista curada: aparece como "já está" e não dá para escolher
  await field.fill(already.name)
  const hit = page.locator('li button', { hasText: already.name }).first()
  await expect(hit.getByText('já está')).toBeVisible()
  await expect(hit).toBeDisabled()

  // sem vídeo: sugestão diz "sem vídeo", aviso "sem vídeo no card" e a mudança marca "sem vídeo"
  await field.fill(noVideo!.name.slice(0, 2))
  await field.fill(noVideo!.name)
  const sug = page.locator('li button', { hasText: noVideo!.name }).first()
  await expect(sug.getByText('sem vídeo')).toBeVisible()
  await sug.click()
  await expect(page.getByRole('alert').filter({ hasText: /Sem vídeo no card\./ })).toBeVisible()
  await page.getByRole('button', { name: '+ adicionar à mudança' }).click()
  const added = page.locator('li', { hasText: '+ nova' }).filter({ hasText: noVideo!.name })
  await expect(added.getByText('sem vídeo')).toBeVisible()

  // nome fora do catálogo: recusado, sem sinônimo sugerido
  await field.fill('Agachamento Kettlebell Inventado e2e')
  await expect(page.locator('li button', { hasText: 'Agachamento Kettlebell Inventado e2e' })).toHaveCount(0)
  await page.getByRole('button', { name: '+ adicionar à mudança' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /o nome não está na lista do catálogo do app.*sinônimo não vale/ })).toBeVisible()

  // S6 do intermediário: a tela só oferece S1…S5; pela API, recusada com o motivo
  await expect(page.getByLabel('S5 séries B')).toBeVisible()
  await expect(page.getByLabel('S6 séries B')).toHaveCount(0)
  const s6 = await api<{ rejected: { index: number; reason: string }[] }>(request, 'POST', '/api/products/weight-training/rules/preview', {
    generator: 'nxt-lift-intermediario',
    changes: [{ kind: 'period', week: 6, field: 'sets', tier: 'B', from: '', to: '4' }, { kind: 'period', week: 1, field: 'sets', tier: 'Z', from: '', to: '4' }],
  })
  expect(s6.rejected.map((r) => r.index)).toEqual([0, 1])
  expect(s6.rejected[0].reason).toMatch(/5 semanas/)
  test.info().annotations.push({ type: 'recusas', description: s6.rejected.map((r) => r.reason).join(' | ') })

  // resumo, cópias que serão tocadas (repo e arquivo) e o selo "ainda não está no ar"
  const summary = page.locator('#mudanca')
  await expect(summary.getByText('Mudança · 1 item')).toBeVisible()
  await expect(summary.getByText('ainda não está no ar')).toBeVisible()
  await expect(summary.getByText(/Arquivos que serão tocados · \d+ cópias/)).toBeVisible()
  await expect(summary.getByText(/skills\/nxt-lift-intermediario\//).first()).toBeVisible()
  await summary.getByPlaceholder(/academias parceiras/).fill('e2e: cliente pediu um exercício sem vídeo')
  await summary.getByRole('button', { name: 'abrir trabalho com essa mudança' }).click()
  const opened = summary.getByRole('status').filter({ hasText: /Trabalho w-\d+ aberto com essa mudança/ })
  await expect(opened).toBeVisible()
  const id = /w-\d+/.exec(await opened.innerText())![0]
  const w = await api<WorkLite>(request, 'GET', `/api/works/${id}`)
  expect(w.kind).toBe('regras')
  expect(w.rules).toMatchObject({ mode: 'mudar', generator: 'nxt-lift-intermediario' })
  expect(w.rules!.changes).toEqual([expect.objectContaining({ kind: 'add', exercise: noVideo!.name, video: null })])
  expect(JSON.stringify(w)).toContain('e2e: cliente pediu um exercício sem vídeo')
  expectMainsIntact()

  // checklist das cópias e a aba Regras do trabalho (no ar × trabalho)
  await page.goto(`/works/${id}`)
  await expect(page.getByText(/rules-parity (verde|vermelho)/).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Cópias · \d+\/\d+$/ })).toBeVisible()
  await page.getByRole('button', { name: 'Regras', exact: true }).click()
})

test('anexos no pedido: planilha e imagem aceitas com nome e tamanho; > 10 MB, xlsx com entidade e o 11º recusados; ficam com o trabalho', async ({ page, request }) => {
  await page.goto('/products/weight-training/rules/edit?gen=nxt-lift-intermediario')
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Mudar a partir de arquivos' }) })
  const input = card.locator('input[type=file]')
  const list = card.getByRole('list', { name: 'anexos do pedido' })
  const xlsx = Buffer.from(
    buildXlsx({ shared: ['Exercício', 'Tier'], sheets: [{ name: 'TIER LIST', xml: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Afundo BW</t></is></c><c r="B2" t="inlineStr"><is><t>A</t></is></c></row>') }] }),
  )
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  await input.setInputFiles([
    { name: 'tier list do coach.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx },
    { name: 'foto do quadro.png', mimeType: 'image/png', buffer: png },
  ])
  for (const [name, kind] of [['tier list do coach.xlsx', 'planilha'], ['foto do quadro.png', 'foto']]) {
    const row = list.locator('li', { hasText: name })
    await expect(row.getByText(new RegExp(`\\d+ K?B · ${kind} · ✓ anexado`))).toBeVisible()
  }

  // maior que 10 MB: recusado com a mensagem do limite; os aceitos continuam
  await input.setInputFiles([{ name: 'video grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0x25) }])
  await expect(list.locator('li', { hasText: 'video grande.pdf' }).getByText('✕ recusado: O arquivo passa de 10 MB.')).toBeVisible()
  // planilha com entidade (conteúdo perigoso): recusada pelo servidor, com o motivo
  const evil = Buffer.from(buildXlsx({ sheets: [{ name: 'A', xml: sheetXml('') }], sharedXml: '<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY x "boom">]><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>&x;</t></si></sst>' }))
  await input.setInputFiles([{ name: 'planilha perigosa.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: evil }])
  const evilRow = list.locator('li', { hasText: 'planilha perigosa.xlsx' })
  await expect(evilRow.getByText(/✕ recusado: .+/)).toBeVisible()
  test.info().annotations.push({ type: 'xlsx com entidade', description: await evilRow.innerText() })
  // tipo não aceito
  await input.setInputFiles([{ name: 'script.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }])
  await expect(list.locator('li', { hasText: 'script.exe' }).getByText(/✕ recusado: Tipo de arquivo não aceito/)).toBeVisible()

  // até 10 por pedido: mais 8 textos chegam a 10; o 11º é recusado
  await input.setInputFiles(Array.from({ length: 8 }, (_, i) => ({ name: `nota ${i + 1}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`nota ${i + 1}`) })))
  await expect(list.getByText('✓ anexado', { exact: false })).toHaveCount(10)
  await input.setInputFiles([{ name: 'nota 11.txt', mimeType: 'text/plain', buffer: Buffer.from('11') }])
  await expect(list.locator('li', { hasText: 'nota 11.txt' }).getByText('✕ recusado: No máximo 10 anexos por pedido.')).toBeVisible()
  await expect(list.locator('li', { hasText: 'tier list do coach.xlsx' }).getByText(/✓ anexado/)).toBeVisible()
  await expect(list.locator('li', { hasText: 'foto do quadro.png' }).getByText(/✓ anexado/)).toBeVisible()

  // o pedido com anexos vira trabalho: anexos no detalhe, nada gravado na main
  await card.getByPlaceholder(/o que mudou\?/).fill('e2e: o coach mandou a tier list nova e uma foto do quadro')
  await card.getByRole('button', { name: /^abrir trabalho com 10 anexo\(s\)$/ }).click()
  const opened = card.getByRole('status').filter({ hasText: /Trabalho w-\d+ aberto com os anexos/ })
  await expect(opened).toBeVisible()
  const id = /w-\d+/.exec(await opened.innerText())![0]
  const w = await api<WorkLite>(request, 'GET', `/api/works/${id}`)
  expect(w.attachments?.map((a) => a.name)).toEqual(expect.arrayContaining(['tier list do coach.xlsx', 'foto do quadro.png']))
  expect(w.attachments).toHaveLength(10)
  await page.goto(`/works/${id}`)
  await expect(page.getByText('Anexos · 10')).toBeVisible()
  await expect(page.getByText('guardados com o trabalho, fora dos repos')).toBeVisible()
  await expect(page.getByText('tier list do coach.xlsx').first()).toBeVisible()
  expectMainsIntact()
})

test('produto novo só por prompt: assistente pede os dados, revisão com lacuna —, aceitar abre novo-produto e aparece "em andamento" no Início', async ({ page, request }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '🆕 novo produto' }).click()
  await expect(page).toHaveURL(/\/products\/new$/)
  await page.getByPlaceholder(/treino de kettlebell para fazer em casa/).fill('e2e: kettlebell em casa, 3 tiers, 2 ou 3 dias por semana')
  await page.getByRole('button', { name: 'começar com o assistente →' }).click()
  await expect(page).toHaveURL(/draft=w-\d+&passo=2/)
  const draftId = new URL(page.url()).searchParams.get('draft')!
  await expect(page.getByText('Sem anexos: o assistente segue só com o texto do pedido.')).toBeVisible()
  // rascunho: fora de Trabalhos
  expect((await api<{ id: string }[]>(request, 'GET', '/api/works')).map((w) => w.id)).not.toContain(draftId)

  // o operador (falso) manda as regras propostas, com duas lacunas
  await api(request, 'POST', `/api/products/drafts/${draftId}/rules`, {
    rules: {
      tiers: [{ tier: 'S', label: 'composto âncora' }, { tier: 'A' }],
      exercises: [{ name: 'Goblet Squat', tier: 'S', group: 'quadríceps', equipment: 'kettlebell' }],
      splits: [{ freq: 3, name: 'Full body', days: [{ label: 'A', exercises: ['Goblet Squat'] }] }],
      phases: [{ id: 'base', name: 'Base', deload: false }, { id: 'deload', name: 'Deload', deload: true }],
      periodization: [{ week: 1, phaseId: 'base', byTier: { S: { sets: '3', reps: '8' } } }, { week: 4, phaseId: 'deload', byTier: {} }],
      constraints: { daysPerWeek: [2, 3] },
    },
    gaps: [
      { field: 'constraints.weeks', question: 'Quantas semanas tem o ciclo?' },
      { field: 'constraints.durations', question: 'Quanto tempo dura cada sessão?' },
    ],
  })
  await page.getByRole('button', { name: 'continuar →' }).click()
  await expect(page.getByText('O assistente precisa de: nome, slug, modalidade e família base.')).toBeVisible()
  await expect(page.getByText('falta: nome, slug, modalidade, família base')).toBeVisible()
  await page.getByLabel('nome (como o aluno vê)').fill('Kettlebell em Casa e2e')
  await expect(page.getByLabel('slug (endereço no app)')).toHaveValue('kettlebell-em-casa-e2e')
  await page.getByLabel('modalidade').selectOption('Musculação em casa')
  await page.getByLabel('família base (de onde copiar a estrutura)').selectOption('nxt-lift')
  await page.getByRole('button', { name: 'revisar as regras →' }).click()

  // revisão: tiers, exercícios, splits, fases e restrições; lacunas em — com a pergunta
  for (const t of [/^Tiers · 2$/, /^Exercícios · 1$/, /^Splits · 1$/, /^Fases da periodização · 2$/, /^Restrições$/]) await expect(page.getByText(t).first()).toBeVisible()
  await expect(page.getByText('Lacunas · 2')).toBeVisible()
  await expect(page.getByText('Quantas semanas tem o ciclo?').first()).toBeVisible()
  await expect(page.getByText('—', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('rascunho · ainda não é trabalho')).toBeVisible()
  await page.getByRole('button', { name: 'aceitar e abrir trabalho' }).click()
  await expect(page).toHaveURL(new RegExp(`/works/${draftId}$`), { timeout: 120_000 })

  const w = await api<WorkLite>(request, 'GET', `/api/works/${draftId}`)
  expect(w.kind).toBe('novo-produto')
  expect(w.worktrees.map((x) => x.repo).sort()).toEqual(['agents', 'app', 'mastra'])
  expectMainsIntact()

  await page.goto('/')
  const born = page.getByRole('link').filter({ hasText: 'Kettlebell em Casa e2e' })
  await expect(born.getByText('em andamento', { exact: true })).toBeVisible()
  await expect(born.getByText(/Ainda não está no ar/)).toBeVisible()
})

test('Lab: Força p/ Corredores só com 2 e 3 dias, script com custo 0, Mastra sem histórico e S6 do intermediário recusada', async ({ page, request }) => {
  await page.goto('/lab?product=strength-runners')
  await expect(page.getByText('Respostas da anamnese · Força para Corredores')).toBeVisible()
  await page.waitForLoadState('networkidle')
  const gerador = page.locator('select').nth(0)
  await expect(async () => {
    await gerador.selectOption('nxt-strength-runners-script')
    await expect(gerador).toHaveValue('nxt-strength-runners-script', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  const days = page.locator('label').filter({ has: page.getByText('a regra do gerador aceita: 2, 3', { exact: true }) })
  await expect(days).toBeVisible()
  const chips = (await days.getByRole('button').allInnerTexts()).map((t) => t.trim())
  expect(chips).toHaveLength(2)
  expect(chips.join(' ')).toMatch(/2.*3/)
  await expect(page.getByText(/restrições do gerador: dias por semana 2 ou 3/)).toBeVisible()
  await expect(page.getByText('💲 custo: 0').first()).toBeVisible()

  await page.goto('/lab?product=weight-training')
  await expect(page.getByText('Respostas da anamnese · Musculação')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(async () => {
    await gerador.selectOption('generate-microcycle-weight-training-free')
    await expect(gerador).toHaveValue('generate-microcycle-weight-training-free', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await expect(page.getByText('💲 custo: sem histórico').first()).toBeVisible()
  await expect(page.getByText(/custo: US\$|custo: \$/)).toHaveCount(0)

  // intermediário: S1…S5 (sem S6); a S6 por outro caminho (API) é recusada com o motivo
  await expect(async () => {
    await gerador.selectOption('nxt-lift-intermediate-script')
    await expect(gerador).toHaveValue('nxt-lift-intermediate-script', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await expect(page.getByText(/ciclo de 5 semanas/)).toBeVisible()
  // (o 1º chip fica dentro do <label> do campo: o texto do botão é o que conta)
  const weekChips = page.locator('main button').filter({ hasText: /^S\d+$/ })
  await expect(weekChips).toHaveText(['S1', 'S2', 'S3', 'S4', 'S5'])
  // respostas válidas de um cenário do produto (a anamnese é conferida antes da semana)
  const prod = await api<{ scenarios: { answers: Record<string, unknown> }[] }>(request, 'GET', '/api/products/weight-training')
  const anamnese = { ...prod.scenarios[0].answers, skillLevel: 'intermediate' }
  const r = await request.post(`${API}/api/lab/runs`, {
    data: { target: { kind: 'script', id: 'nxt-lift-intermediate-script' }, source: { kind: 'main' }, input: { product: 'weight-training', anamnese, semana: 6, seed: 4242 } },
  })
  expect(r.status()).toBe(400)
  const body = (await r.json()) as { error: string }
  expect(body.error).toMatch(/o ciclo do intermediário tem 5 semanas/)
  test.info().annotations.push({ type: 'S6 do intermediário', description: body.error })
})

let cycleId = ''

test('ciclo completo do intermediário: S1…S5 com a mesma seed e a tela Ciclo com o deload destacado e as validações', async ({ page }) => {
  await page.goto('/lab?product=weight-training')
  await expect(page.getByText('Respostas da anamnese · Musculação')).toBeVisible()
  await page.waitForLoadState('networkidle')
  const [gerador, versao] = [page.locator('select').nth(0), page.locator('select').nth(1)]
  await expect(async () => {
    await gerador.selectOption('nxt-lift-intermediate-script')
    await versao.selectOption('main')
    await expect(gerador).toHaveValue('nxt-lift-intermediate-script', { timeout: 1_000 })
    await expect(versao).toHaveValue('main', { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await page.getByText(/ciclo completo \(S1…S5, mesma seed\)/).click()
  await expect(page.getByText('💲 custo: 0').first()).toBeVisible()
  await page.getByRole('button', { name: 'gerar ciclo (5 semanas)' }).click()
  await expect(page).toHaveURL(/\/cycles\/[\w-]+/, { timeout: 120_000 })
  cycleId = workIdOf(page)
  await expect(page.getByText('gerando…')).toHaveCount(0, { timeout: 170_000 })

  await expect(page.getByText(/· 5 semanas · seed \d+ \(a mesma em todas\)/)).toBeVisible()
  await expect(page.getByText('origem: no ar (main)')).toBeVisible()
  await expect(page.getByText(/custo real/)).toBeVisible()
  // linha do tempo S1…S5, com a S5 (deload) destacada
  for (const n of [1, 2, 3, 4]) await expect(page.getByRole('button', { name: `S${n}`, exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'S5 · deload' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^S6/ })).toHaveCount(0)
  const deload = page.locator('ol li button').filter({ hasText: 'deload' })
  await expect(deload).toHaveCount(1)
  await expect(deload).toHaveClass(/bg-info/)
  // validações do ciclo (cada uma ✓/✕ com a evidência) e a progressão por exercício
  const checks = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Validações do ciclo' }) })
  await expect(checks.getByText(/tudo confere|\d+ de \d+ falharam/)).toBeVisible()
  expect(await checks.locator('li').count()).toBeGreaterThanOrEqual(3)
  await expect(page.getByText('Progressão por exercício · séries × reps · RIR')).toBeVisible()
  test.info().annotations.push({ type: 'ciclo', description: `${cycleId}: ${(await checks.locator('li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).join(' | ')}` })
})

test('símbolo único: nenhuma célula de ausente com "!" ou "·" em Regras, Lab, Ciclo, Trabalhos e Perguntas', async ({ page }) => {
  for (const gen of ['nxt-lift-avancado', 'nxt-lift-iniciante-lesao']) {
    await page.goto(rulesUrl('weight-training', gen))
    await expect(page.locator('#periodizacao')).toBeVisible()
    await onlyDashForAbsent(page, `Regras ${gen}`)
  }
  await page.goto('/products/strength-runners?tab=regras')
  await expect(page.locator('#restricoes')).toBeVisible()
  await onlyDashForAbsent(page, 'Regras Força p/ Corredores')
  await page.goto('/lab?product=weight-training')
  await expect(page.getByText('Respostas da anamnese · Musculação')).toBeVisible()
  await onlyDashForAbsent(page, 'Lab')
  await page.goto(`/cycles/${cycleId}`)
  await expect(page.getByText('Validações do ciclo')).toBeVisible()
  await onlyDashForAbsent(page, 'Ciclo')
  await page.goto('/works')
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await onlyDashForAbsent(page, 'Trabalhos')
  await page.goto('/products/strength-runners')
  await expect(page.locator('tr', { hasText: 'Qual seu objetivo principal?' })).toBeVisible()
  await onlyDashForAbsent(page, 'Perguntas')
})

test('checagens: rules-parity por gerador e cycle-weeks com problema, e "abrir trabalho de sync" a partir do cycle-weeks', async ({ page, request }) => {
  await page.goto('/sync')
  const card = (id: string) => page.locator('div.rounded-lg').filter({ has: page.locator('span.font-mono', { hasText: new RegExp(`^${id}$`) }) }).first()
  const parity = card('rules-parity')
  await expect(parity).toBeVisible({ timeout: 60_000 })
  // por gerador: iguais, divergentes e ausentes contra a fonte única (ou o script); a divergência plantada do avançado entra
  await expect(parity.getByText(/avançado/).first()).toBeVisible()
  const cw = card('cycle-weeks')
  await expect(cw).toBeVisible()
  // o app do sandbox é a fixture (sem o macrociclo do n8n: n8n —); o "8 a 12" das mains
  // reais é conferido pelo teste real do nxt-domain (`src/drift/rules.test.ts`)
  await expect(cw.getByText('Acima do limite, a semana não volta para a S1 (no intermediário, da S6 em diante cai sempre no deload).').first()).toBeVisible()
  await expect(cw.getByText(/^• semanas lado a lado — nível: regra · script \(SEMANA_MAX\) · Mastra \(zod\) · n8n \(macrociclo\)/)).toBeVisible()
  await expect(cw.getByText(/^• intermediário: regra 5 \(do script\) · script 5 · Mastra 1–6 · n8n .* — não volta para a S1$/)).toBeVisible()
  await expect(cw.getByText(/^• avançado: regra 6 \(fonte única\) · script 6 · Mastra 1–6/)).toBeVisible()
  await expect(parity.getByText(/Musculação — iniciante contra o script \(sem fonte única\): skill \d+ ✓ · \d+ ✕ · \d+ —/)).toBeVisible()
  test.info().annotations.push({ type: 'rules-parity', description: (await parity.innerText()).replace(/\s+/g, ' ').slice(0, 600) })
  test.info().annotations.push({ type: 'cycle-weeks', description: (await cw.innerText()).replace(/\s+/g, ' ').slice(0, 600) })

  await cw.getByRole('button', { name: 'abrir trabalho de sync' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  const w = await api<{ request?: unknown; worktrees: unknown[] }>(request, 'GET', `/api/works/${workIdOf(page)}`)
  expect(JSON.stringify(w)).toMatch(/cycle-weeks/)
  expectMainsIntact()
})
