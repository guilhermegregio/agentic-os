// Permissões das ações de escrita das regras (plano agentic-nxt-regras-e-templates, T08),
// no servidor com acesso (origem única, cabeçalhos do `tailscale serve`): com um token de
// leitura, Regras e Ciclo inteiros (selos e validações) e nenhuma ação de escrita
// habilitada — e a API recusa sem efeito; sem `anexos:enviar`, o texto do pedido envia e
// anexar fica desabilitado com o motivo.
import { expect, test, type Page } from '@playwright/test'
import { runCli } from '../server/access/cli.js'
import { ACCESS_ORIGIN, accessSandbox, TAILNET_HEADERS } from './env.js'

test.describe.configure({ mode: 'serial' })

const TOKEN_KEY = 'nxtag:token'
const sb = accessSandbox()
const tokens = { leitura: '', semAnexos: '' }

async function api(method: 'GET' | 'POST', path: string, token: string, data?: unknown) {
  const r = await fetch(`${ACCESS_ORIGIN}${path}`, { method, headers: { ...TAILNET_HEADERS, 'x-nxtag-token': token, 'content-type': 'application/json' }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) })
  const body: unknown = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  return { status: r.status, body }
}

async function create(args: string[]) {
  const out: string[] = []
  expect(await runCli(['create', ...args], sb.dataDir, { out: (l) => out.push(l), err: (l) => out.push(l) })).toBe(0)
  const t = out.find((l) => /^nxtag_[A-Za-z0-9]+_/.test(l))
  expect(t, out.join('\n')).toBeTruthy()
  return t!
}

async function as(page: Page, token: string, path: string) {
  await page.goto('/entrar')
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const)
  await page.goto(path)
  await expect(page.getByText('conferindo o acesso…')).toHaveCount(0)
}

/** Botões de escrita visíveis: cada um desabilitado (nenhum habilitado). */
async function writesDisabled(page: Page, name: RegExp) {
  const all = await page.getByRole('button', { name }).filter({ visible: true }).all()
  for (const b of all) await expect(b, `"${await b.innerText()}" habilitado`).toBeDisabled()
  return all.length
}

test.beforeAll(async () => {
  tokens.leitura = await create(['--role', 'leitura', '--name', 'Leitura · regras e2e'])
  tokens.semAnexos = await create(['--cap', 'trabalhos:criar', '--name', 'Pedido sem anexos · e2e'])
})

test('leitura: Regras com selos e o Ciclo com validações; nenhuma ação de escrita habilitada; a API recusa sem efeito', async ({ page }) => {
  await as(page, tokens.leitura, '/products/weight-training?tab=regras&gen=nxt-lift-iniciante')
  await expect(page.getByRole('note')).toBeVisible()
  // tudo visível, inclusive selos (cabeçalhos das cópias) e a legenda
  await expect(page.locator('#periodizacao thead th', { hasText: 'Script' })).toBeVisible()
  await expect(page.locator('#exercicios')).toBeVisible()
  // mudar, consolidar e alinhar: desabilitados com o motivo
  await expect(page.getByRole('button', { name: /mudar regras/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /consolidar regras/ })).toBeDisabled()
  await expect(page.getByText('Seu acesso não permite editar as regras.').first()).toBeVisible()
  const n = await writesDisabled(page, /mudar regras|consolidar regras|abrir trabalho para alinhar/)
  expect(n).toBeGreaterThanOrEqual(2)

  // Início: novo produto desabilitado com o motivo
  await page.goto('/')
  await expect(page.getByRole('button', { name: /novo produto/ })).toBeDisabled()
  await expect(page.getByText('Seu acesso não permite criar produtos.').first()).toBeVisible()

  // Ciclo: linha do tempo e validações visíveis, sem escrita
  await page.goto('/cycles/cyc-e2e-fixed-advanced')
  await expect(page.getByRole('heading', { name: 'Validações do ciclo' })).toBeVisible()
  await expect(page.getByText(/seed 4242 \(a mesma em todas\)/)).toBeVisible()
  await writesDisabled(page, /abrir trabalho|gerar|validar|promover/)
  // "pedir ajuste" do Ciclo abre o painel, mas o envio fica travado com o motivo (sem trabalho)
  const ask = page.getByRole('button', { name: /pedir ajuste/ }).filter({ visible: true })
  if (await ask.count()) {
    await ask.first().click()
    const dialog = page.locator('aside').filter({ has: page.getByPlaceholder(/Ex\.: na musculação/) })
    await dialog.getByPlaceholder(/Ex\.: na musculação/).fill('leitura tentando pedir')
    await expect(dialog.getByRole('button', { name: 'abrir trabalho →' })).toBeDisabled()
    await expect(dialog.getByText('Seu acesso não permite abrir pedidos de ajuste.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: /anexar arquivos/ })).toBeDisabled()
    test.info().annotations.push({ type: 'achado', description: 'Ciclo: "💬 pedir ajuste" aparece habilitado para leitura (abre o painel; o envio fica travado). Nas outras telas o AskBtn some.' })
  }

  // direto no servidor: recusado (403) e nenhum trabalho criado
  const before = ((await api('GET', '/api/works', tokens.leitura)).body as unknown[]).length
  const calls: [string, unknown][] = [
    ['/api/products/weight-training/rules/works', { generator: 'nxt-lift-iniciante', changes: [{ kind: 'remove', exercise: 'x' }], text: 'x' }],
    ['/api/products/weight-training/rules/consolidate', { generator: 'nxt-lift-iniciante' }],
    ['/api/products/weight-training/rules/align', { generator: 'nxt-lift-iniciante', rule: 'tier S' }],
    ['/api/products/weight-training/rules/preview', { generator: 'nxt-lift-iniciante', changes: [] }],
    ['/api/products/drafts', { text: 'produto x' }],
    ['/api/works', { text: 'pedido x' }],
  ]
  for (const [path, data] of calls) {
    const r = await api('POST', path, tokens.leitura, data)
    expect(r.status, `${path} → ${JSON.stringify(r.body)}`).toBe(403)
  }
  const form = new FormData()
  form.set('file', new File([new TextEncoder().encode('nota')], 'nota.txt'))
  const up = await fetch(`${ACCESS_ORIGIN}/api/attachments`, { method: 'POST', headers: { ...TAILNET_HEADERS, 'x-nxtag-token': tokens.leitura }, body: form })
  expect(up.status).toBe(403)
  expect(((await api('GET', '/api/works', tokens.leitura)).body as unknown[]).length).toBe(before)
})

test('sem anexos:enviar: o pedido de ajuste envia o texto e anexar fica desabilitado com o motivo', async ({ page }) => {
  await as(page, tokens.semAnexos, '/')
  await page.getByRole('button', { name: /pedir ajuste/ }).first().click()
  const dialog = page.locator('aside').filter({ has: page.getByPlaceholder(/Ex\.: na musculação/) })
  await expect(dialog.getByRole('button', { name: /anexar arquivos/ })).toBeDisabled()
  await expect(dialog.getByText('Seu acesso não permite enviar anexos.')).toBeVisible()
  await dialog.getByPlaceholder(/Ex\.: na musculação/).fill('e2e sem anexos: o iniciante com lesão de joelho ainda recebe agachamento livre')
  await dialog.getByRole('button', { name: 'abrir trabalho →' }).click()
  await expect(page).toHaveURL(/\/works\/w-\d+$/)
  await expect(page.getByText('e2e sem anexos: o iniciante com lesão de joelho ainda recebe agachamento livre').first()).toBeVisible()
  // a API também recusa o anexo sem efeito
  const form = new FormData()
  form.set('file', new File([new TextEncoder().encode('nota')], 'nota.txt'))
  const up = await fetch(`${ACCESS_ORIGIN}/api/attachments`, { method: 'POST', headers: { ...TAILNET_HEADERS, 'x-nxtag-token': tokens.semAnexos }, body: form })
  expect(up.status).toBe(403)
})
