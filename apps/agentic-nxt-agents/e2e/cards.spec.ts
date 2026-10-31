// Fidelidade dos cards (T07, passo 2): o card de um `parsed_data` fixo
// (`web/src/features/run/fixtures/advanced-w1.json`, semeado pelo server do e2e) na tela
// Run × o mesmo card na rota de preview isolada (a que o iframe do worktree do app usa),
// e × a baseline aprovada em `e2e/baseline/`. Comparação com pixelmatch. Desde a T08
// (regras), também o card da tela Ciclo (ciclo de 1 semana com o mesmo run) × a baseline.
//
// O white-label não entra aqui: rodá-lo local exige Supabase + login + uma linha de
// `microcycle` com esse `parsed_data` (escrita num banco), o que o e2e não faz.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'

const RUN = 'run-e2e-fixed-advanced-w1'
/** Ciclo de 1 semana com o mesmo run (semeado pelo server do e2e). */
const CYCLE = 'cyc-e2e-fixed-advanced'
/** Fração máxima de pixels diferentes (antialias de fonte entre execuções). */
const TOLERANCE = Number(process.env.NXTAG_E2E_PIXEL_TOLERANCE ?? 0.002)
const BASELINE = fileURLToPath(new URL('./baseline/card-advanced-w1-day1.png', import.meta.url))
const PHONE = { width: 378, height: 768 }

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  // sem cursor piscando nem animação no meio do screenshot
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' })
}

/** Recorte `width`×`height` a partir de (`x`, `y`). */
function crop(img: PNG, x: number, y: number, width: number, height: number): PNG {
  const out = new PNG({ width, height })
  PNG.bitblt(img, out, x, y, width, height, 0, 0)
  return out
}

/** Cantos arredondados da moldura do celular (2.2rem − borda): fora da comparação. */
const CORNER = 30
function maskCorners(img: PNG) {
  const { width: w, height: h } = img
  for (const [x0, y0] of [[0, 0], [w - CORNER, 0], [0, h - CORNER], [w - CORNER, h - CORNER]])
    for (let y = y0; y < y0 + CORNER; y++) for (let x = x0; x < x0 + CORNER; x++) img.data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4)
}

/**
 * Pixels diferentes entre `a` e `b` (pixelmatch), com registro: o elemento pode cair em
 * coordenada fracionária, então tenta deslocamentos de até ±2px e fica com o melhor.
 */
function diff(a: Buffer, b: Buffer, out: string): { ratio: number; pixels: number; shift: [number, number] } {
  const A0 = PNG.sync.read(a)
  const B0 = PNG.sync.read(b)
  expect(Math.abs(A0.width - B0.width) + Math.abs(A0.height - B0.height), 'mesmas dimensões (±1px)').toBeLessThanOrEqual(2)
  const M = 2
  const width = Math.min(A0.width, B0.width) - 2 * M
  const height = Math.min(A0.height, B0.height) - 2 * M
  const A = crop(A0, M, M, width, height)
  maskCorners(A)
  let best = { pixels: Infinity, shift: [0, 0] as [number, number], img: null as PNG | null }
  for (let dy = -M; dy <= M; dy++)
    for (let dx = -M; dx <= M; dx++) {
      const B = crop(B0, M + dx, M + dy, width, height)
      maskCorners(B)
      const d = new PNG({ width, height })
      const pixels = pixelmatch(A.data, B.data, d.data, width, height, { threshold: 0.1 })
      if (pixels < best.pixels) best = { pixels, shift: [dx, dy], img: d }
    }
  if (best.pixels && best.img) writeFileSync(out, PNG.sync.write(best.img))
  return { ratio: best.pixels / (width * height), pixels: best.pixels, shift: best.shift }
}

test('card do parsed_data fixo: tela Run = preview isolado = baseline', async ({ page }, info) => {
  await page.goto(`/runs/${RUN}`)
  const phone = page.locator('.phone-frame').first()
  await expect(phone.getByText('Remada Curvada Barra').first()).toBeVisible()
  await settle(page)
  const inRun = await phone.locator('> div').screenshot()

  const preview = await page.context().newPage()
  await preview.setViewportSize(PHONE)
  await preview.goto(`/preview/runs/${RUN}?day=1&section=workouts`)
  await expect(preview.getByText('Remada Curvada Barra').first()).toBeVisible()
  await settle(preview)
  const inPreview = await preview.screenshot()

  writeFileSync(info.outputPath('card-run.png'), inRun)
  writeFileSync(info.outputPath('card-preview.png'), inPreview)
  const a = diff(inRun, inPreview, info.outputPath('diff-run-x-preview.png'))
  console.log(`pixelmatch run × preview: ${a.pixels} px (${(a.ratio * 100).toFixed(3)}%, deslocamento ${a.shift.join(',')})`)
  expect(a.ratio).toBeLessThanOrEqual(TOLERANCE)

  if (!existsSync(BASELINE) || process.env.NXTAG_E2E_UPDATE_BASELINE === '1') {
    mkdirSync(fileURLToPath(new URL('./baseline/', import.meta.url)), { recursive: true })
    writeFileSync(BASELINE, inRun)
    test.info().annotations.push({ type: 'baseline', description: `baseline gravada em ${BASELINE}` })
    return
  }
  const b = diff(inRun, readFileSync(BASELINE), info.outputPath('diff-run-x-baseline.png'))
  console.log(`pixelmatch run × baseline: ${b.pixels} px (${(b.ratio * 100).toFixed(3)}%, deslocamento ${b.shift.join(',')})`)
  expect(b.ratio).toBeLessThanOrEqual(TOLERANCE)
})

test('card da tela Ciclo (mesmo run) = card do Run = baseline', async ({ page }, info) => {
  await page.goto(`/runs/${RUN}`)
  const runPhone = page.locator('.phone-frame:visible').first()
  await expect(runPhone.getByText('Remada Curvada Barra').first()).toBeVisible()
  await settle(page)
  const inRun = await runPhone.locator('> div').screenshot()

  await page.goto(`/cycles/${CYCLE}?semana=1`)
  await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(CYCLE)
  const phone = page.locator('.phone-frame:visible').first()
  await expect(phone.getByText('Remada Curvada Barra').first()).toBeVisible()
  await settle(page)
  const inCycle = await phone.locator('> div').screenshot()
  writeFileSync(info.outputPath('card-ciclo.png'), inCycle)

  const a = diff(inCycle, inRun, info.outputPath('diff-ciclo-x-run.png'))
  console.log(`pixelmatch ciclo × run: ${a.pixels} px (${(a.ratio * 100).toFixed(3)}%, deslocamento ${a.shift.join(',')})`)
  expect(a.ratio).toBeLessThanOrEqual(TOLERANCE)
  expect(existsSync(BASELINE), 'baseline gravada pelo teste do Run').toBeTruthy()
  const b = diff(inCycle, readFileSync(BASELINE), info.outputPath('diff-ciclo-x-baseline.png'))
  console.log(`pixelmatch ciclo × baseline: ${b.pixels} px (${(b.ratio * 100).toFixed(3)}%, deslocamento ${b.shift.join(',')})`)
  expect(b.ratio).toBeLessThanOrEqual(TOLERANCE)
})

test('saída que o app não entende: erro legível no lugar do card, a tela segue', async ({ page }) => {
  await page.goto('/runs/run-e2e-broken-format')
  await expect(page.locator('.phone-frame').first().getByRole('alert')).toContainText(/O app não entende este treino|não segue o formato/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('run-e2e-broken-format')
  await expect(page.getByText(/problema\(s\) de formato/)).toBeVisible()
})
