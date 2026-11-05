// Acesso por token (plano agentic-nxt-acesso-remoto, T07): no servidor com acesso, na
// origem única (web/dist + API) e com os cabeçalhos do `tailscale serve` em todo pedido do
// navegador — nunca loopback, como um aparelho da tailnet.
//
// Primeiro admin pela CLI → entrar colando o token → os 4 papéis vendo e não vendo os
// botões → 403 da API (auditado como negado) → criar acesso pela tela (segredo uma vez,
// QR de uso único) e avulso travado → revogar (quem está usando cai para Entrar) →
// Publicar com a receita FALSA do e2e: dry-run → confirmação pelo nome → log → "No ar" →
// desfazer. No fim, as mains reais dos repos NXT não mudaram.
import { execFileSync } from 'node:child_process'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { runCli } from '../server/access/cli.js'
import { ACCESS_ORIGIN, accessSandbox, API_PORT, TAILNET_HEADERS } from './env.js'

test.describe.configure({ mode: 'serial' })

const ASK = 'na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento'
const PRODUCT = 'Musculação'
const TOKEN_KEY = 'nxtag:token'
const sb = accessSandbox()

type Role = 'admin' | 'operador' | 'validador' | 'leitura'
const tokens = {} as Record<Role, string>
let workId = ''

/** Pedido à API como aparelho da tailnet (cabeçalhos do `tailscale serve`), ou `loopback` (a própria máquina). */
async function api(method: 'GET' | 'POST' | 'DELETE', path: string, o: { token?: string; data?: unknown; loopback?: boolean } = {}) {
  const headers: Record<string, string> = { ...(o.loopback ? {} : TAILNET_HEADERS), ...(o.token ? { 'x-nxtag-token': o.token } : {}) }
  // `fetch` do Node: os contextos do Playwright herdam os cabeçalhos de proxy do projeto
  const r = await fetch(`${ACCESS_ORIGIN}${path}`, { method, headers: { ...headers, 'content-type': 'application/json' }, ...(o.data !== undefined ? { body: JSON.stringify(o.data) } : {}) })
  const body: unknown = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  return { status: r.status, body }
}
const ok = async (method: 'GET' | 'POST' | 'DELETE', path: string, o: Parameters<typeof api>[2] = {}) => {
  const r = await api(method, path, o)
  expect(r.status, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`).toBeLessThan(300)
  return r.body
}

/** Entra com o token já salvo no aparelho (como quem colou antes) e abre `path`. */
/** Plano mandado e aprovado pela API (loopback = operador interno): sem isso o app não prepara. */
async function approvePlan(id: string, repos: string[]) {
  await ok('POST', `/api/works/${id}/plan`, {
    loopback: true,
    data: { change: ['Muda o treino do avançado com lesão.'], why: 'pedido do e2e', repos, files: [], test: ['Gerar os cenários no ar × neste trabalho.'] },
  })
  await ok('POST', `/api/works/${id}/plan/approve`, { loopback: true })
}

/**
 * A pessoa (a máquina, sem o token do assistente) testa com o trabalho: um cenário no ar ×
 * trabalho depois da última alteração — sem isso o app não deixa validar.
 */
async function humanTest(id: string) {
  await new Promise((r) => setTimeout(r, 1_100)) // o commit do operate conta até o fim do segundo dele
  await ok('POST', '/api/lab/runs?wait=1', {
    loopback: true,
    data: {
      target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
      source: { kind: 'worktree', workId: id },
      input: { product: 'weight-training', anamnese: {}, semana: 3 },
      batch: { scenarios: ['wt-adv-ombro'], semanas: [3], compareWithMain: true },
    },
  })
}

async function as(page: Page, token: string, path = '/') {
  await page.goto('/entrar')
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const)
  await page.goto(path)
  await expect(page.getByText('conferindo o acesso…')).toHaveCount(0)
}

async function fresh(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: ACCESS_ORIGIN, extraHTTPHeaders: TAILNET_HEADERS, locale: 'pt-BR', viewport: { width: 1600, height: 1000 } })
  return { ctx, page: await ctx.newPage() }
}

const sandboxHead = (repo: 'mastra' | 'agents') => execFileSync('git', ['-C', sb.roots[repo], 'rev-parse', 'main'], { encoding: 'utf8' }).trim()

test.beforeAll(async () => {
  // um trabalho em "Pronto p/ produção" que toca nxtapp-vps e nxt-training-agents (pela máquina, como operador)
  const w = (await ok('POST', '/api/works', { loopback: true, data: { text: ASK } })) as { id: string }
  workId = w.id
  await approvePlan(workId, ['agents', 'mastra'])
  await ok('POST', `/api/works/${workId}/prepare`, { loopback: true, data: { repos: ['agents', 'mastra'] } })
  await ok('POST', `/api/__e2e/works/${workId}/operate`, { loopback: true })
  await humanTest(workId)
  const v = (await ok('POST', `/api/works/${workId}/validate`, { loopback: true })) as { step: number }
  expect(v.step).toBe(6)
})

test.afterAll(async () => {
  // nenhuma escrita nas mains reais dos repos NXT durante a suíte
  const r = (await ok('GET', '/api/__e2e/mains', { loopback: true })) as { changed: string[] }
  expect(r.changed).toEqual([])
})

test('sem token pela tailnet: 401 e a tela leva para Entrar; proxy nunca conta como loopback', async ({ page }) => {
  const r = await api('GET', '/api/works')
  expect(r.status).toBe(401)
  // na própria máquina, sem token e sem cabeçalho de proxy: operador
  const me = (await ok('GET', '/api/access/me', { loopback: true })) as { principal: { via: string; role: string; caps: string[] } }
  expect(me.principal).toMatchObject({ via: 'loopback', role: 'operador' })
  expect(me.principal.caps).not.toContain('deploy')
  expect(me.principal.caps).not.toContain('acessos:gerenciar')
  // loopback cria trabalho, mas não cria token nem publica nem marca como no ar
  expect((await api('POST', '/api/access/tokens', { loopback: true, data: { name: 'x', role: 'leitura' } })).status).toBe(403)
  expect((await api('POST', `/api/works/${workId}/publish/run`, { loopback: true, data: { confirm: PRODUCT } })).status).toBe(403)
  expect((await api('POST', `/api/works/${workId}/publish`, { loopback: true })).status).toBe(403)

  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
  await expect(page.getByRole('heading', { name: 'Entrar com seu token' })).toBeVisible()
  // recarregar outra rota pelo endereço também cai em Entrar (fallback de SPA + 401)
  await page.goto('/works')
  await expect(page).toHaveURL(/\/entrar$/)
})

test('primeiro admin pela CLI: token impresso uma vez e entrar colando, sem colar de novo ao reabrir', async ({ page }) => {
  const out: string[] = []
  const code = await runCli(['create', '--role', 'admin', '--name', 'Admin · e2e'], sb.dataDir, { out: (l) => out.push(l), err: (l) => out.push(l) })
  expect(code).toBe(0)
  tokens.admin = out.find((l) => /^nxtag_[A-Za-z0-9]+_/.test(l))!
  expect(tokens.admin, out.join('\n')).toBeTruthy()
  expect(out).toContain('Copie agora. Este token aparece só esta vez.')
  // a lista da CLI nunca mostra o segredo
  const list: string[] = []
  await runCli(['list'], sb.dataDir, { out: (l) => list.push(l), err: (l) => list.push(l) })
  expect(list.join('\n')).not.toContain(tokens.admin)

  await page.goto('/entrar')
  await page.getByPlaceholder('nxtag_…').fill(tokens.admin)
  await page.getByRole('button', { name: 'entrar' }).click()
  const welcome = page.getByRole('status').filter({ hasText: 'Bem-vindo, Admin · e2e.' })
  await expect(welcome).toBeVisible()
  await expect(welcome.getByText('Admin', { exact: true })).toBeVisible()
  await expect(welcome).toContainText('tudo, inclusive publicar e gerenciar acessos')
  await expect(page).toHaveURL(new RegExp(`^${ACCESS_ORIGIN}/$`))
  // o token só no localStorage, nunca na barra
  expect(page.url()).not.toContain(tokens.admin)

  await page.reload()
  await expect(page).toHaveURL(new RegExp(`^${ACCESS_ORIGIN}/$`))
  // rodapé do menu: nome, aparelho e selo; admin vê Acessos e a regra de publicar no lugar do aviso
  const seal = page.getByTestId('role-seal').first()
  await expect(seal.getByText('Admin · e2e')).toBeVisible()
  await expect(seal.getByText(/Windows|Linux|Mac/)).toBeVisible()
  await expect(seal.getByText('Admin', { exact: true })).toBeVisible()
  await expect(page.locator('aside').first().getByRole('link', { name: /Acessos/ })).toBeVisible()
  await expect(page.getByText(/no ar = main · .*em andamento = worktree/)).toBeVisible()
  await expect(page.getByText('publicar: só você, pela receita (o assistente nunca publica)')).toBeVisible()
  await expect(page.getByText(/deploy bloqueado — só\s*wtree/)).toHaveCount(0)
  // desktop (1600 px): menu lateral, sem a barra inferior do celular
  await expect(page.getByRole('navigation', { name: 'navegação principal' })).toBeHidden()
})

test('na própria máquina (loopback de verdade, sem token): entra como operador, sem Entrar; admin local só com token', async ({ page }) => {
  // tira os cabeçalhos do `tailscale serve` que o projeto põe em todo pedido
  await page.route('**/*', (route) => {
    const headers = { ...route.request().headers() }
    for (const h of Object.keys(TAILNET_HEADERS)) delete headers[h]
    return route.continue({ headers })
  })
  await page.goto('/')
  await expect(page).toHaveURL(new RegExp(`^${ACCESS_ORIGIN}/$`))
  const seal = page.getByTestId('role-seal').first()
  await expect(seal.getByText('esta máquina')).toBeVisible()
  await expect(seal.getByText('Operador', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Acessos/ })).toHaveCount(0)
  await expect(page.getByText(/deploy bloqueado — só\s*wtree/)).toBeVisible()
  await page.goto(`/works/${workId}`)
  await expect(page.getByRole('button', { name: /marcar como no ar \(mergeado\)/ })).toBeDisabled()

  // com token admin, na mesma máquina, gerenciar acessos funciona
  const r = await api('POST', '/api/access/tokens', { loopback: true, token: tokens.admin, data: { name: 'local · e2e', role: 'leitura' } })
  expect(r.status).toBe(201)
})

test('token inválido e vencido não entram', async ({ page }) => {
  await page.goto('/entrar')
  await page.getByPlaceholder('nxtag_…').fill('nxtag_naoexis_' + 'x'.repeat(43))
  await page.getByRole('button', { name: 'entrar' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Token inválido')
  await expect(alert).toContainText('Confira se copiou o token inteiro')
  await expect(page).toHaveURL(/\/entrar$/)

  // vencido: criado pela API com validade de 1,5 s
  const soon = (await ok('POST', '/api/access/tokens', { token: tokens.admin, data: { name: 'Vence logo', role: 'leitura', expiresAt: new Date(Date.now() + 1500).toISOString() } })) as { token: string }
  await page.waitForTimeout(2000)
  await page.getByPlaceholder('nxtag_…').fill(soon.token)
  await page.getByRole('button', { name: 'entrar' }).click()
  await expect(page.getByRole('alert')).toContainText('Acesso vencido')
})

test('Acessos: criar com papel pela tela, segredo uma vez com QR; avulso trava deploy e acessos', async ({ page }) => {
  await as(page, tokens.admin, '/acessos')
  await page.getByRole('button', { name: '+ novo acesso' }).click()
  const dialog = page.getByRole('dialog', { name: 'novo acesso' })
  await dialog.getByPlaceholder('Ex.: Coach Ana · celular').fill('Coach Ana · celular')
  await dialog.getByRole('button', { name: /^Validador/ }).click()
  await dialog.getByRole('button', { name: '30 dias' }).click()
  const created = page.waitForResponse((r) => r.url().endsWith('/api/access/tokens') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'criar acesso' }).click()
  const body = (await (await created).json()) as { token: string; qr: { code: string } }
  tokens.validador = body.token

  const secret = page.getByRole('dialog', { name: 'segredo do acesso' })
  await expect(secret.getByText('Copie agora.')).toBeVisible()
  await expect(secret.getByText(/Este token aparece só esta vez/)).toBeVisible()
  await expect(secret.getByTestId('secret')).toHaveText(tokens.validador)
  await expect(secret.getByRole('button', { name: 'copiar token' })).toBeVisible()
  await expect(secret.getByText(/uso único · vale até .* \(10 min\)/)).toBeVisible()
  await secret.getByRole('button', { name: 'já copiei, fechar' }).click()

  // na lista: papel, começo do token, nunca usado; nem a lista nem a API mostram o segredo
  const row = page.locator('tr', { hasText: 'Coach Ana · celular' })
  await expect(row.getByText('Validador', { exact: true })).toBeVisible()
  await expect(row.getByText('nunca usado')).toBeVisible()
  await expect(page.getByText(tokens.validador)).toHaveCount(0)
  expect(JSON.stringify(await ok('GET', '/api/access/tokens', { token: tokens.admin }))).not.toContain(tokens.validador.split('_').slice(2).join('_'))

  // avulso: ver sempre marcado; deploy e acessos travados; criar só com mais uma capacidade
  await page.getByRole('button', { name: '+ novo acesso' }).click()
  await dialog.getByPlaceholder('Ex.: Coach Ana · celular').fill('Script avulso')
  await dialog.getByRole('button', { name: /^Avulso/ }).click()
  const capLabel = (id: string) => dialog.locator('label').filter({ has: page.locator('span.font-mono', { hasText: new RegExp(`^${id}( · só no papel admin)?$`) }) })
  const cap = (id: string) => capLabel(id).locator('input[type=checkbox]')
  await expect(cap('ver')).toBeChecked()
  await expect(cap('ver')).toBeDisabled()
  for (const id of ['deploy', 'acessos:gerenciar']) {
    await expect(cap(id)).toBeDisabled()
    await expect(capLabel(id)).toContainText('só no papel admin')
  }
  await expect(dialog.getByRole('button', { name: 'criar acesso' })).toBeDisabled()
  await cap('lab:script').check()
  await expect(dialog.getByRole('button', { name: 'criar acesso' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'cancelar' }).click()

  // a API também recusa avulso com deploy/acessos, sem criar nada
  const before = ((await ok('GET', '/api/access/tokens', { token: tokens.admin })) as unknown[]).length
  for (const c of ['deploy', 'acessos:gerenciar']) expect((await api('POST', '/api/access/tokens', { token: tokens.admin, data: { name: 'não', capabilities: ['ver', c] } })).status).toBe(400)
  expect(((await ok('GET', '/api/access/tokens', { token: tokens.admin })) as unknown[]).length).toBe(before)

  // QR: abre o app já com o acesso, sem o token na barra nem em URL nenhuma; segunda vez não vale
  const phone = await page.context().browser()!.newContext({ baseURL: ACCESS_ORIGIN, extraHTTPHeaders: TAILNET_HEADERS, viewport: { width: 390, height: 844 } })
  const urls: string[] = []
  phone.on('request', (r) => urls.push(r.url()))
  const p1 = await phone.newPage()
  await p1.goto(`/entrar#qr=${body.qr.code}`)
  await expect(p1.getByRole('status').filter({ hasText: 'Bem-vindo, Coach Ana · celular.' })).toBeVisible()
  await expect(p1).toHaveURL(new RegExp(`^${ACCESS_ORIGIN}/$`))
  expect(p1.url()).not.toContain('qr=')
  expect(urls.filter((u) => u.includes(tokens.validador) || u.includes(body.qr.code))).toEqual([])
  await phone.close()
  const again = await page.context().browser()!.newContext({ baseURL: ACCESS_ORIGIN, extraHTTPHeaders: TAILNET_HEADERS })
  const p2 = await again.newPage()
  await p2.goto(`/entrar#qr=${body.qr.code}`)
  await expect(p2.getByRole('alert')).toContainText('Este QR não vale mais')
  await expect(p2.getByRole('alert')).toContainText('Peça outro ao admin')
  await expect(p2).toHaveURL(/\/entrar$/)
  await again.close()

  // os outros dois papéis, para os testes seguintes
  for (const role of ['operador', 'leitura'] as const) tokens[role] = ((await ok('POST', '/api/access/tokens', { token: tokens.admin, data: { name: `${role} · e2e`, role } })) as { token: string }).token
})

test('admin vê tudo: Acessos, publicar…, marcar como no ar e dry-run', async ({ page }) => {
  await as(page, tokens.admin, `/works/${workId}`)
  await expect(page.getByText('Pronto p/ produção').first()).toBeVisible()
  await expect(page.getByRole('link', { name: /publicar…/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'marcar como no ar (mergeado)' })).toBeEnabled()
  await page.goto(`/works/${workId}/publicar`)
  await expect(page.getByText('Publicar é só para admin.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'rodar dry-run' })).toBeEnabled()
})

test('operador: sem Acessos; publicar e marcar como no ar travados com o motivo; cria trabalho e roda dry-run', async ({ page }) => {
  await as(page, tokens.operador)
  await expect(page.getByTestId('role-seal').first().getByText('Operador', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /Acessos/ })).toHaveCount(0)
  await expect(page.getByText(/deploy bloqueado — só\s*wtree/)).toBeVisible()
  await expect(page.getByRole('button', { name: '💬 pedir ajuste' }).first()).toBeEnabled()

  await page.goto(`/works/${workId}`)
  await expect(page.getByRole('button', { name: /marcar como no ar \(mergeado\)/ })).toBeDisabled()
  await expect(page.getByText('Seu acesso não permite publicar em produção.').first()).toBeVisible()

  await page.goto(`/works/${workId}/publicar`)
  await expect(page.getByText('Publicar é só para admin.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'rodar dry-run' })).toBeEnabled()

  // pela API: publicar dá 403 com a capacidade que falta e entra como negado
  const r = await api('POST', `/api/works/${workId}/publish/run`, { token: tokens.operador, data: { confirm: PRODUCT } })
  expect(r.status).toBe(403)
  expect(r.body).toMatchObject({ missing: 'deploy', code: 'forbidden' })
  expect((await api('POST', `/api/works/${workId}/publish`, { token: tokens.operador })).status).toBe(403)
})

test('validador: gera pelo script e dá feedback; sem pedir ajuste; dry-run e Acessos travados', async ({ page }) => {
  await as(page, tokens.validador)
  await expect(page.getByTestId('role-seal').first().getByText('Validador', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /pedir ajuste/ })).toHaveCount(0)

  await page.goto('/runs/run-e2e-fixed-advanced-w1')
  await expect(page.getByText('Seu acesso não permite dar nota e feedback nos treinos.')).toHaveCount(0)

  // Testar: pelo script habilitado; pelo Mastra, travado com o motivo
  await page.goto('/lab?product=weight-training')
  await expect(page.getByText('Respostas da anamnese · Musculação')).toBeVisible()
  const gerador = page.locator('select').nth(0)
  await gerador.selectOption('nxt-lift-advanced-lesao-script')
  await expect(gerador).toHaveValue('nxt-lift-advanced-lesao-script')
  await expect(page.getByRole('button', { name: 'gerar treino' })).toBeEnabled()
  await gerador.selectOption('generate-microcycle-weight-training-free')
  await expect(page.getByRole('button', { name: /gerar treino/ })).toBeDisabled()
  await expect(page.getByText('Seu acesso não permite gerar treino pelo Mastra.').first()).toBeVisible()

  // Qualidade: promover travado com o motivo
  await page.goto('/quality')
  await expect(page.getByText('Seu acesso não permite promover uma skill na qualidade.').first()).toBeVisible()

  await page.goto(`/works/${workId}/publicar`)
  await expect(page.getByText('Publicar é só para admin.')).toBeVisible()
  await expect(page.getByRole('button', { name: /rodar dry-run/ })).toBeDisabled()
  await expect(page.getByText('Seu acesso não permite conversar com o assistente e validar trabalhos.').first()).toBeVisible()

  // Acessos aberta direto: a tela diz o motivo e volta para o Início
  await page.goto('/acessos')
  await expect(page.getByRole('heading', { name: 'Acessos' })).toBeVisible()
  await expect(page.getByText(/não permite gerenciar os acessos/)).toBeVisible()
  await expect(page.getByRole('link', { name: '← voltar para o Início' })).toBeVisible()

  // a API decide: validador não abre trabalho
  expect((await api('POST', '/api/works', { token: tokens.validador, data: { text: 'não' } })).status).toBe(403)
})

test('leitura só vê: telas abrem e nada que muda algo está habilitado; a API recusa com 403 auditado', async ({ page }) => {
  await as(page, tokens.leitura)
  await expect(page.getByTestId('role-seal').first().getByText('Leitura', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /pedir ajuste/ })).toHaveCount(0)
  await page.goto('/runs/run-e2e-fixed-advanced-w1')
  await expect(page.getByText('Seu acesso não permite dar nota e feedback nos treinos.').first()).toBeVisible()
  await page.goto(`/works/${workId}/publicar`)
  await expect(page.getByRole('button', { name: /rodar dry-run/ })).toBeDisabled()
  for (const path of ['/works', '/quality', '/sync', '/lab', '/products/weight-training']) {
    await page.goto(path)
    await expect(page.locator('main')).not.toBeEmpty()
    await expect(page).toHaveURL(new RegExp(`${path.replace(/[/?]/g, '\\$&')}$`))
  }

  // escrita direto na API, sem passar pela tela
  const before = ((await ok('GET', '/api/works', { token: tokens.leitura })) as unknown[]).length
  const r = await api('POST', '/api/works', { token: tokens.leitura, data: { text: 'burlando a tela' } })
  expect(r.status).toBe(403)
  expect(r.body).toMatchObject({ code: 'forbidden', missing: 'trabalhos:criar', error: expect.stringMatching(/^Seu acesso não permite /) })
  expect(((await ok('GET', '/api/works', { token: tokens.leitura })) as unknown[]).length).toBe(before)
  const denied = (await ok('GET', '/api/access/audit?filter=denied', { token: tokens.admin })) as { action: string; name: string; detail: { missing?: string } }[]
  expect(denied.find((e) => e.action === 'POST /api/works' && e.name === 'leitura · e2e')?.detail.missing).toBe('trabalhos:criar')
})

test('Publicar (receita falsa do e2e): dry-run sem mudar nada → confirmar pelo nome → log → No ar → desfazer', async ({ page }) => {
  // trabalho fora de "Pronto p/ produção": recusado com "valide primeiro"
  const other = (await ok('POST', '/api/works', { loopback: true, data: { text: 'corrida: ajustar o longão da semana 2' } })) as { id: string }
  const early = await api('POST', `/api/works/${other.id}/publish/dry-run`, { token: tokens.admin })
  expect(early.status).toBe(409)
  expect(String((early.body as { error: string }).error)).toMatch(/^valide primeiro/)
  expect((await api('POST', `/api/works/${other.id}/publish/run`, { token: tokens.admin, data: { confirm: 'Corrida' } })).status).toBe(409)

  const before = { mastra: sandboxHead('mastra'), agents: sandboxHead('agents') }
  await as(page, tokens.admin, `/works/${workId}/publicar`)
  await expect(page.getByRole('heading', { name: /🚀 Publicar · / })).toBeVisible()
  // uma receita por repo, nxt-training-agents antes do Mastra; a sem rollback avisa
  const text = await page.locator('main').innerText()
  expect(text.indexOf('Mastra (falsa, e2e)')).toBeGreaterThan(-1)
  expect(text.indexOf('nxt-training-agents (só merge)')).toBeGreaterThan(-1)
  expect(text.indexOf('nxt-training-agents (só merge)')).toBeLessThan(text.indexOf('Mastra (falsa, e2e)'))
  await expect(page.getByText('sem rollback: se der errado, desfazer será manual').first()).toBeVisible()

  await page.getByRole('button', { name: 'rodar dry-run' }).click()
  await expect(page.getByText('Dry-run: tudo certo para publicar')).toBeVisible()
  await expect(page.getByText(/git merge --ff-only/).first()).toBeVisible()
  await expect(page.getByText(/Conferir que a main de nxtapp-vps está limpa/).first()).toBeVisible()
  await expect(page.getByText(/Servidor alcançável/).first()).toBeVisible()
  await expect(page.locator('main')).toContainText(/⚠ Sem rollback: .*Se der errado, desfazer será manual/)
  // o dry-run não muda nenhum repo
  expect({ mastra: sandboxHead('mastra'), agents: sandboxHead('agents') }).toEqual(before)

  // confirmação: só com o nome exato do produto (a API também recusa outro nome)
  const go = page.getByRole('button', { name: `🚀 publicar ${PRODUCT} agora` }).last()
  const confirm = page.getByLabel('nome do produto para confirmar')
  await confirm.fill('Musculacao')
  await expect(go).toBeDisabled()
  const wrong = await api('POST', `/api/works/${workId}/publish/run`, { token: tokens.admin, data: { confirm: 'Corrida' } })
  expect(wrong.status).toBe(400)
  expect(String((wrong.body as { error: string }).error)).toContain('confirmação errada')
  await confirm.fill(PRODUCT)
  await expect(go).toBeEnabled()
  await go.click()

  await expect(page.getByText(`✓ ${PRODUCT} está no ar.`)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/deploy-mastra falso do e2e/).first()).toBeVisible()
  await expect(page.getByText(/node -e/).first()).toBeVisible()
  // a "main" do sandbox avançou por ff-only nos dois repos; o trabalho está No ar
  expect(sandboxHead('mastra')).not.toBe(before.mastra)
  expect(sandboxHead('agents')).not.toBe(before.agents)
  expect(((await ok('GET', `/api/works/${workId}`, { token: tokens.admin })) as { step: number }).step).toBe(7)

  // desfazer: rollback (falso) para a tag anotada; volta para "Pronto p/ produção"
  await page.getByRole('button', { name: '↶ desfazer (rollback)' }).click()
  await expect(page.getByText('↶ Desfeito.')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/rollback falso do e2e: TAG=e2e-20261031/).first()).toBeVisible()
  expect(((await ok('GET', `/api/works/${workId}`, { token: tokens.admin })) as { step: number }).step).toBe(6)

  // auditoria: publicações com quem, cada passo e o tempo
  await page.goto('/acessos?tab=auditoria')
  await page.getByRole('button', { name: 'publicações' }).click()
  await expect(page.getByText(/publicou|publicação/).first()).toBeVisible()
  const pubs = (await ok('GET', '/api/access/audit?filter=publish', { token: tokens.admin })) as { action: string; name: string; detail?: Record<string, unknown> }[]
  expect(pubs.some((e) => e.name === 'Admin · e2e' && /publish/.test(e.action))).toBeTruthy()
})

test('Publicar trabalho só em nxt-training-agents (receita falsa): dry-run → confirmação → log → aviso de sincronização → trabalho sync', async ({ page }) => {
  // trabalho em "Pronto p/ produção" que só toca nxt-training-agents
  const w = (await ok('POST', '/api/works', { loopback: true, data: { text: 'skill do avançado com lesão: nota sobre ombro' } })) as { id: string }
  await approvePlan(w.id, ['agents'])
  await ok('POST', `/api/works/${w.id}/prepare`, { loopback: true, data: { repos: ['agents'] } })
  await ok('POST', `/api/__e2e/works/${w.id}/operate`, { loopback: true })
  await humanTest(w.id)
  expect(((await ok('POST', `/api/works/${w.id}/validate`, { loopback: true })) as { step: number }).step).toBe(6)
  const plan = (await ok('GET', `/api/works/${w.id}/publish/plan`, { token: tokens.admin })) as { recipes: { repo: string }[]; syncNotice?: string; productName: string }
  expect(plan.recipes.map((r) => r.repo)).toEqual(['agents'])
  expect(plan.syncNotice).toMatch(/scripts\/package-skills\.sh → dist\/.*nxtapp-vps\/specs\/.*receita Skills/)

  const before = { mastra: sandboxHead('mastra'), agents: sandboxHead('agents') }
  await as(page, tokens.admin, `/works/${w.id}/publicar`)
  await expect(page.getByRole('heading', { name: /🚀 Publicar · / })).toBeVisible()
  // tem receita (não pergunta o que fazer) e avisa que não tem rollback
  await expect(page.getByText('Sem receita')).toHaveCount(0)
  await expect(page.locator('main')).toContainText('nxt-training-agents (só merge)')
  await expect(page.getByText('sem rollback: se der errado, desfazer será manual').first()).toBeVisible()
  // o aviso de sincronização é do pós-publicação
  await expect(page.getByRole('note', { name: 'aviso de sincronização' })).toHaveCount(0)

  await page.getByRole('button', { name: 'rodar dry-run' }).click()
  await expect(page.getByText('Dry-run: tudo certo para publicar')).toBeVisible()
  await expect(page.getByText(/Conferir que a main de nxt-training-agents está limpa/).first()).toBeVisible()
  await expect(page.locator('main')).toContainText(/⚠ Sem rollback: .*Se der errado, desfazer será manual/)
  expect({ mastra: sandboxHead('mastra'), agents: sandboxHead('agents') }).toEqual(before)

  const name = plan.productName
  const go = page.getByRole('button', { name: `🚀 publicar ${name} agora` }).last()
  await page.getByLabel('nome do produto para confirmar').fill(name)
  await expect(go).toBeEnabled()
  await go.click()

  await expect(page.getByText(`✓ ${name} está no ar.`)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/git merge --ff-only/).first()).toBeVisible()
  expect(sandboxHead('agents')).not.toBe(before.agents)
  expect(sandboxHead('mastra')).toBe(before.mastra)
  expect(((await ok('GET', `/api/works/${w.id}`, { token: tokens.admin })) as { step: number }).step).toBe(7)

  // aviso fixo de sincronização + abrir o trabalho sync pelo serviço de trabalhos
  const notice = page.getByRole('note', { name: 'aviso de sincronização' })
  await expect(notice).toContainText('As skills só valem em produção depois de empacotar (scripts/package-skills.sh → dist/), copiar para nxtapp-vps/specs/ e publicar a receita Skills.')
  await notice.getByRole('button', { name: 'abrir trabalho de sincronização' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  const syncId = page.url().split('/').at(-1)!
  expect(syncId).not.toBe(w.id)
  const sync = (await ok('GET', `/api/works/${syncId}`, { token: tokens.admin })) as { kind: string; about?: string; ask: string }
  expect(sync.kind).toBe('sync')
  expect(sync.about).toBe(`publicar:sync-agents:${w.id}`)
  expect(sync.ask).toContain(w.id)
})

test('Publicar desligado sem NXTAG_DEPLOY=1 (o servidor do desktop): 403 com a explicação', async () => {
  const r = await fetch(`http://127.0.0.1:${API_PORT}/api/works/w-001/publish/dry-run`, { method: 'POST' })
  expect(r.status).toBe(403)
  expect((await r.json()) as { error: string }).toMatchObject({ error: 'publicar está desligado neste servidor' })
})

test('revogar: confirmação, quem usa cai para Entrar na próxima ação e o token revogado diz quem revogou', async ({ page, browser }) => {
  const ana = await fresh(browser)
  await as(ana.page, tokens.validador, '/')
  await expect(ana.page.getByTestId('role-seal').first().getByText('Coach Ana · celular')).toBeVisible()

  await as(page, tokens.admin, '/acessos')
  const row = page.locator('tr', { hasText: 'Coach Ana · celular' })
  await row.getByRole('button', { name: 'revogar' }).click()
  await expect(row.getByText(/Revogar “Coach Ana · celular”\?/)).toBeVisible()
  await expect(row).toContainText(/sai na hora .*Não dá para desfazer/)
  await row.getByRole('button', { name: 'revogar agora' }).click()
  await expect(row).toContainText(/revogado/)

  // a próxima ação de quem estava usando: Entrar, com o motivo (nenhuma tela quebrada)
  await ana.page.locator('aside').first().getByRole('link', { name: /Trabalhos/ }).click()
  await expect(ana.page).toHaveURL(/\/entrar$/)
  await expect(ana.page.getByRole('alert')).toContainText('Acesso revogado')
  await ana.ctx.close()

  // entrar com o revogado: quem revogou e a orientação
  const again = await fresh(browser)
  await again.page.goto('/entrar')
  await again.page.getByPlaceholder('nxtag_…').fill(tokens.validador)
  await again.page.getByRole('button', { name: 'entrar' }).click()
  await expect(again.page.getByRole('alert')).toContainText('Acesso revogado')
  await expect(again.page.getByRole('alert')).toContainText('por Admin · e2e')
  await expect(again.page.getByRole('alert')).toContainText('Peça um novo acesso ao admin')
  await again.ctx.close()

  // auditoria (tela): criar, revogar e negados aparecem, com filtro
  await page.goto('/acessos?tab=auditoria')
  await page.getByRole('button', { name: 'acessos', exact: true }).click()
  await expect(page.getByText('Coach Ana · celular').first()).toBeVisible()
  await page.getByRole('button', { name: /^negados/ }).click()
  await expect(page.getByText('negado').first()).toBeVisible()
})

test('sair: o token é apagado do aparelho e volta para Entrar', async ({ page }) => {
  await page.goto('/entrar')
  await page.getByPlaceholder('nxtag_…').fill(tokens.operador)
  await page.getByRole('button', { name: 'entrar' }).click()
  await expect(page).toHaveURL(new RegExp(`^${ACCESS_ORIGIN}/$`))
  await page.getByRole('button', { name: 'trocar de acesso / sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  expect(await page.evaluate((k) => localStorage.getItem(k), TOKEN_KEY)).toBeNull()
  await page.reload()
  await expect(page).toHaveURL(/\/entrar$/)
})
