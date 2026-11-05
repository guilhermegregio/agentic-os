// Fluxo do trabalho com acesso por token (plano agentic-nxt-fluxo-do-trabalho, T05): no
// servidor com acesso, pela tailnet (cabeçalhos do `tailscale serve`), contra o contrato
// `agentic-nxt-fluxo-do-trabalho.feature`:
//
// - "Sem a capacidade de operar não se aprova": quem só tem `ver` lê o plano, mas os
//   botões ficam travados com o motivo e a API recusa;
// - "Teste disparado pelo assistente não conta": o que vem com o token do assistente não
//   marca o item "Testado por você depois da última alteração" (e validar segue recusado).
import { expect, test } from '@playwright/test'
import { runCli } from '../server/access/cli.js'
import { ACCESS_ORIGIN, accessSandbox, TAILNET_HEADERS } from './env.js'

test.describe.configure({ mode: 'serial' })

const TOKEN_KEY = 'nxtag:token'
const TESTED = 'Testado por você depois da última alteração'
let reader = ''
let workId = ''

/** Pedido à API: com `token` pela tailnet, sem ele na própria máquina (loopback = operador interno). */
async function api(method: 'GET' | 'POST', path: string, o: { token?: string; data?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(o.token ? { ...TAILNET_HEADERS, 'x-nxtag-token': o.token } : {}) }
  const r = await fetch(`${ACCESS_ORIGIN}${path}`, { method, headers, ...(o.data !== undefined ? { body: JSON.stringify(o.data) } : {}) })
  const body: unknown = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  return { status: r.status, body }
}
const ok = async <T = unknown>(method: 'GET' | 'POST', path: string, o: Parameters<typeof api>[2] = {}) => {
  const r = await api(method, path, o)
  expect(r.status, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`).toBeLessThan(300)
  return r.body as T
}

type Detail = { workPlan: { status: string }; ready: { id: string; label: string; done: boolean; evidence?: string }[]; lastChangeAt?: string; lastHumanTestAt?: string }

const PLAN = {
  change: ['O avançado com lesão de ombro passa a treinar com RIR mais alto na semana 3.'],
  why: 'Com o ombro machucado, chegar perto da falha aumenta o risco.',
  repos: [{ repo: 'mastra', why: 'o script que monta o treino do avançado com lesão' }],
  files: [{ repo: 'mastra', path: 'packages/nxt-lift-advanced-lesao-script/src/render.ts', note: 'o RIR sobe na semana 3' }],
  test: ['Gerar o cenário do ombro no ar × neste trabalho.'],
}

/** Um cenário no ar × trabalho no worktree (quem dispara decide se conta como teste seu). */
const generate = (token?: string) =>
  ok('POST', '/api/lab/runs?wait=1', {
    ...(token ? { token } : {}),
    data: {
      target: { kind: 'script', id: 'nxt-lift-advanced-lesao-script' },
      source: { kind: 'worktree', workId },
      input: { product: 'weight-training', anamnese: {}, semana: 3 },
      batch: { scenarios: ['wt-adv-ombro'], semanas: [3], compareWithMain: true },
    },
  })

test.beforeAll(async () => {
  const out: string[] = []
  expect(await runCli(['create', '--role', 'leitura', '--name', 'Leitura · fluxo'], accessSandbox().dataDir, { out: (l) => out.push(l), err: (l) => out.push(l) })).toBe(0)
  reader = out.find((l) => /^nxtag_[A-Za-z0-9]+_/.test(l))!
  expect(reader, out.join('\n')).toBeTruthy()
  workId = (await ok<{ id: string }>('POST', '/api/works', { data: { text: 'e2e fluxo (acesso): RIR do avançado com lesão de ombro' } })).id
  await ok('POST', `/api/works/${workId}/plan`, { data: PLAN })
})

test('sem "trabalhos:operar": lê o plano, mas não aprova nem pede ajuste — e vê o motivo', async ({ page }) => {
  await page.goto('/entrar')
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, reader] as const)
  await page.goto(`/works/${workId}`)
  await expect(page.getByText('conferindo o acesso…')).toHaveCount(0)

  const card = page.locator('#plano')
  await expect(card.getByRole('heading', { name: 'Plano para você aprovar' })).toBeVisible()
  await expect(card.getByText(PLAN.change[0])).toBeVisible()
  await expect(card.getByText(PLAN.why)).toBeVisible()
  await expect(card.getByRole('button', { name: '🔒 pedir ajuste' })).toBeDisabled()
  await expect(card.getByRole('button', { name: '🔒 ✓ aprovar o plano' })).toBeDisabled()
  await expect(card.getByText('🔒 Seu acesso não permite conversar com o assistente e validar trabalhos.').first()).toBeVisible()

  // a API recusa do mesmo jeito, sem efeito
  expect((await api('POST', `/api/works/${workId}/plan/approve`, { token: reader })).status).toBe(403)
  expect((await api('POST', `/api/works/${workId}/plan/revise`, { token: reader, data: { text: 'ajuste' } })).status).toBe(403)
  expect((await ok<Detail>('GET', `/api/works/${workId}`)).workPlan.status).toBe('proposed')
})

test('teste disparado pelo assistente não conta: o item segue não feito e validar é recusado; o seu marca', async () => {
  // a pessoa (na própria máquina) aprova; o assistente prepara e altera
  await ok('POST', `/api/works/${workId}/plan/approve`)
  await ok('POST', `/api/works/${workId}/prepare`, { data: { repos: ['mastra'] } })
  // alteração pelo `/edit` (não o `operate`): o access.spec já publicou o RIR na main do sandbox
  await ok('POST', `/api/__e2e/works/${workId}/edit`, { data: { repo: 'mastra', path: PLAN.files[0].path, append: '\n// e2e: RIR do avançado com lesão revisto\n' } })
  await new Promise((r) => setTimeout(r, 1_100)) // o commit conta até o fim do segundo dele

  // só o assistente gera cenários depois da última alteração
  const { token: operator } = await ok<{ token: string }>('GET', '/api/__e2e/operator-token')
  await generate(operator)
  let d = await ok<Detail>('GET', `/api/works/${workId}`)
  const item = () => d.ready.find((r) => r.id === 'tested')
  expect(d.lastChangeAt).toBeTruthy()
  expect(d.lastHumanTestAt).toBeUndefined()
  expect(item()).toMatchObject({ label: TESTED, done: false })
  expect(item()?.evidence).toMatch(/você ainda não testou com este trabalho/)
  const refused = await api('POST', `/api/works/${workId}/validate`)
  expect(refused.status).toBe(409)
  expect((refused.body as { error: string }).error).toMatch(/falta testar com este trabalho depois da última alteração/)

  // o mesmo cenário disparado pela pessoa marca o item
  await generate()
  d = await ok<Detail>('GET', `/api/works/${workId}`)
  expect(item()).toMatchObject({ label: TESTED, done: true })
})

test.afterAll(async () => {
  // nenhuma escrita nas mains reais dos repos NXT
  const r = await ok<{ changed: string[] }>('GET', '/api/__e2e/mains')
  expect(r.changed).toEqual([])
})
