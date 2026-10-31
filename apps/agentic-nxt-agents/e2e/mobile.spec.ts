// Celular (plano agentic-nxt-acesso-remoto, T07): 390×844, na origem única do servidor
// com acesso, com token e os cabeçalhos do `tailscale serve` — como o celular pela tailnet.
//
// Barra inferior e gaveta → Início, Produto (pareamento em cartões), Run (cards visíveis e
// iguais ao preview isolado, validação e feedback em abas), Trabalhos, Trabalho com a conversa em
// tela cheia e ao vivo, Testar, Qualidade, Sync, Acessos e Publicar — nenhuma com rolagem
// horizontal da página, alvos de toque de 44 px e nenhum pedido a outro endereço.
import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import { runCli } from '../server/access/cli.js'
import { ACCESS_ORIGIN, accessSandbox } from './env.js'

test.describe.configure({ mode: 'serial' })

const RUN = 'run-e2e-fixed-advanced-w1'
const TOKEN_KEY = 'nxtag:token'
let token = ''
let workId = ''
/** Pedidos do navegador a qualquer origem que não seja a do app. */
const foreign: string[] = []

test.beforeAll(async () => {
  const out: string[] = []
  expect(await runCli(['create', '--role', 'admin', '--name', 'Admin · celular'], accessSandbox().dataDir, { out: (l) => out.push(l), err: (l) => out.push(l) })).toBe(0)
  token = out.find((l) => /^nxtag_[A-Za-z0-9]+_/.test(l))!
  // um trabalho com conversa (pela própria máquina, como operador)
  // `fetch` do Node: os contextos do Playwright herdam os cabeçalhos de proxy do projeto
  const r = await fetch(`${ACCESS_ORIGIN}/api/works`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'no celular: o aquecimento do iniciante está longo demais' }) })
  expect(r.ok, String(r.status)).toBeTruthy()
  workId = ((await r.json()) as { id: string }).id
})

test.afterAll(async () => {
  expect(foreign, 'nenhum pedido fora da origem única (nada de 127.0.0.1:<outra porta>)').toEqual([])
})

test.beforeEach(async ({ page }) => {
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.origin !== ACCESS_ORIGIN && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) foreign.push(r.url())
  })
  await page.goto('/entrar')
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const)
})

/** A página não rola na horizontal (nem o documento nem o body passam da janela). */
async function noHorizontalScroll(page: Page, where: string) {
  // sem `networkidle`: a tela do trabalho mantém o SSE da conversa aberto
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, win: window.innerWidth }))
  expect(Math.max(m.doc, m.body), `${where}: largura ${JSON.stringify(m)}`).toBeLessThanOrEqual(m.win)
}

/** Botões, abas, selects e links do chrome (fora dos cards) com altura de toque < 44 px. */
async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const out: string[] = []
    const sel = '.app-shell :is(button, [role="tab"], select, summary), .app-shell a[href]'
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      if (el.closest('.phone-frame')) continue
      if (el.matches('a') && el.parentElement?.matches('p, span, dd, td')) continue // ganha a área pelo ::after
      const r = el.getBoundingClientRect()
      const st = getComputedStyle(el)
      if (!r.width || !r.height || st.visibility === 'hidden' || st.display === 'none') continue
      if (r.height < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40)}" ${Math.round(r.height)}px`)
    }
    return out
  })
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' })
}

/** Faixa de `height` px de `img` a partir de (`x`, `y`), na largura toda. */
function region(img: PNG, x: number, y: number, height: number): PNG {
  const out = new PNG({ width: img.width - x, height })
  PNG.bitblt(img, out, x, y, img.width - x, height, 0, 0)
  return out
}

async function open(page: Page, path: string, ready: (p: Page) => Promise<void>) {
  await page.goto(path)
  await ready(page)
  await noHorizontalScroll(page, path)
  expect(await smallTargets(page), `${path}: alvos de toque`).toEqual([])
}

test('Início: barra inferior, gaveta com o selo do papel e sem menu lateral', async ({ page }) => {
  await open(page, '/', async (p) => void (await expect(p.getByRole('navigation', { name: 'navegação principal' })).toBeVisible()))
  const bar = page.getByRole('navigation', { name: 'navegação principal' })
  for (const item of ['Início', 'Trabalhos', 'Testar', 'Run']) await expect(bar.getByRole('link', { name: new RegExp(`${item}$`) })).toBeVisible()
  await expect(page.locator('aside:visible')).toHaveCount(0)
  await bar.getByRole('button', { name: /Menu$/ }).click()
  const drawer = page.getByRole('dialog', { name: 'menu' })
  await expect(drawer.getByRole('link', { name: /Acessos/ })).toBeVisible()
  const seal = drawer.getByTestId('role-seal')
  await expect(seal.getByText('Admin', { exact: true })).toBeVisible()
  await expect(seal.getByText('Admin · celular')).toBeVisible()
  await expect(seal.getByText(/Android/)).toBeVisible()
  await drawer.getByRole('button', { name: 'fechar menu' }).click()
  await expect(drawer).toHaveCount(0)

  // "pedir ajuste" em tela cheia, com como fechar
  await page.getByRole('button', { name: /pedir ajuste/ }).filter({ visible: true }).first().click()
  const ask = page.locator('aside').filter({ has: page.getByPlaceholder(/Ex\.: na musculação/) })
  const box = (await ask.boundingBox())!
  expect([box.x, Math.round(box.width)], 'ocupa a largura toda').toEqual([0, 390])
  expect(box.height).toBeGreaterThanOrEqual(800)
  await ask.getByRole('button', { name: 'fechar' }).click()
  await expect(ask).toHaveCount(0)
})

test('Produto e pareamento em cartões, sem tabela', async ({ page }) => {
  await open(page, '/products/weight-training', async (p) => void (await expect(p.getByRole('heading', { level: 1 })).toContainText('Musculação')))
  await open(page, '/products/strength-runners', async (p) => void (await expect(p.getByText('Qual seu objetivo principal?').filter({ visible: true }).first()).toBeVisible()))
  await expect(page.locator('table:visible')).toHaveCount(0)
})

test('Run: cards visíveis na largura do app, iguais ao preview isolado, e validação/feedback em abas', async ({ page }, info) => {
  await open(page, `/runs/${RUN}`, async (p) => void (await expect(p.locator('.phone-frame').first().getByText('Remada Curvada Barra').first()).toBeVisible()))
  // as abas do Run (botões): treino, validação, feedback e markdown
  const tab = (name: RegExp) => page.getByRole('button', { name }).filter({ visible: true }).first()
  for (const t of [/^Treino$/, /^Validação/, /^Feedback$/, /^Markdown$/]) await expect(tab(t)).toBeVisible()

  // em 390 px o card ocupa a largura do aparelho (a baseline de 378 px é a moldura do
  // desktop): compara com a rota de preview isolada (a do iframe de worktree) na mesma largura
  await settle(page)
  const inRun = PNG.sync.read(await page.locator('.phone-frame').first().locator('> div').screenshot())
  const preview = await page.context().newPage()
  await preview.goto(`/preview/runs/${RUN}?day=1&section=workouts`)
  await expect(preview.getByText('Remada Curvada Barra').first()).toBeVisible()
  await settle(preview)
  const inPreview = PNG.sync.read(await preview.screenshot({ fullPage: true }))
  await preview.close()
  expect(inRun.width, 'card na largura do aparelho').toBe(390)
  expect(inPreview.width).toBe(390)
  // até acima do botão fixo "Concluir treino" (preso à janela no preview e à moldura no Run);
  // o card pode cair em coordenada fracionária: tenta deslocamentos de até ±2 px
  const M = 2
  const height = 680
  expect(Math.min(inRun.height, inPreview.height), 'altura dos dois').toBeGreaterThan(height + 2 * M)
  const a = region(inRun, 0, M, height)
  let best = { pixels: Infinity, shift: 0, img: a }
  for (let dy = -M; dy <= M; dy++) {
    const b = region(inPreview, 0, M + dy, height)
    const d = new PNG({ width: 390, height })
    const pixels = pixelmatch(a.data, b.data, d.data, 390, height, { threshold: 0.1 })
    if (pixels < best.pixels) best = { pixels, shift: dy, img: d }
  }
  writeFileSync(info.outputPath('card-390-run.png'), PNG.sync.write(inRun))
  writeFileSync(info.outputPath('card-390-preview.png'), PNG.sync.write(inPreview))
  if (best.pixels) writeFileSync(info.outputPath('diff-390-run-x-preview.png'), PNG.sync.write(best.img))
  const pixels = best.pixels
  console.log(`pixelmatch 390 px run × preview: ${pixels} px em 390×${height} (deslocamento vertical ${best.shift})`)
  expect(pixels).toBe(0)

  await tab(/^Feedback$/).click()
  await expect(page.getByPlaceholder('Impressão geral do run…')).toBeVisible()
  await expect(page.locator('.phone-frame')).toBeHidden()
})

test('Trabalhos e Trabalho: conversa em tela cheia, ao vivo, sem token na barra', async ({ page }) => {
  await open(page, '/works', async (p) => void (await expect(p.getByText(workId).first()).toBeVisible()))
  await open(page, `/works/${workId}`, async (p) => void (await expect(p.getByText('no celular: o aquecimento do iniciante está longo demais').first()).toBeVisible()))
  await page.getByRole('button', { name: '💬 conversa com o assistente' }).click()
  const chat = page.getByPlaceholder(/^Mensagem para o operador/)
  await expect(chat).toBeVisible()
  // tela cheia, com como fechar (voltar para o trabalho)
  expect((await chat.boundingBox())!.width).toBeGreaterThan(340)
  const back = page.getByRole('button', { name: `← ${workId}` })
  await expect(back).toBeVisible()
  await chat.fill('pode encurtar para 5 minutos')
  await chat.press('Enter')
  // a resposta do operador (falso) chega pelo SSE, ao vivo
  await expect(page.getByText('pode encurtar para 5 minutos').first()).toBeVisible()
  await expect(page.getByText('Anotado.').first()).toBeVisible()
  expect(page.url()).not.toContain('token')
  await back.click()
  await expect(chat).toBeHidden()
})

test('Testar em uma coluna; Qualidade, Sync, Acessos e Publicar sem rolagem horizontal', async ({ page }) => {
  await open(page, '/lab?product=weight-training', async (p) => void (await expect(p.getByText('Respostas da anamnese · Musculação')).toBeVisible()))
  const cols = await page.evaluate(() => {
    const form = document.querySelector('main')!
    const lefts = new Set(Array.from(form.querySelectorAll('select, textarea')).map((e) => Math.round(e.getBoundingClientRect().left)))
    return lefts.size
  })
  expect(cols, 'campos do Testar alinhados numa coluna').toBe(1)
  await open(page, '/quality', async (p) => void (await expect(p.getByText('Skills · base × último')).toBeVisible()))
  await open(page, '/sync', async (p) => void (await expect(p.getByRole('heading', { level: 1 })).toBeVisible()))
  await open(page, '/acessos', async (p) => void (await expect(p.getByRole('button', { name: '+ novo acesso' })).toBeVisible()))
  await open(page, `/works/${workId}/publicar`, async (p) => void (await expect(p.getByRole('heading', { name: /🚀 Publicar · / })).toBeVisible()))
})
