import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Context, Next } from 'hono'
import { createAccess, need, routeCaps, type AppAccess } from '../access/access.js'
import { createApp } from '../boot/app.js'
import type { AppContext } from '../boot/context.js'
import { PREVIEW_COOKIE, previewBase, previewId, register } from './routes.js'

const FEATURES = fileURLToPath(new URL('../boot/__fixtures__/server/', import.meta.url))
/** Pedido "de verdade": com socket (o `@hono/node-server` põe `env.incoming`). */
const sock = (ip = '127.0.0.1') => ({ incoming: { socket: { remoteAddress: ip } } })
const TAILNET = '100.64.0.7'

// Vite de preview falso: ecoa o caminho e os headers que chegaram.
let fake: Server
let fakePort = 0
const seen: { url: string; headers: Record<string, unknown> }[] = []
before(async () => {
  fake = createServer((req, res) => {
    seen.push({ url: req.url ?? '', headers: { ...req.headers } })
    if (new URL(req.url ?? '/', 'http://x').pathname.endsWith('/app.js')) {
      res.writeHead(200, { 'content-type': 'text/javascript', etag: '"v1"', 'set-cookie': 'vite=1' })
      return res.end('export const ok = 1\n')
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(`<!doctype html><p>preview ${req.url}</p>`)
  })
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r))
  fakePort = (fake.address() as AddressInfo).port
})
after(() => fake.close())

async function boot(opts: { wrap?: (a: AppAccess) => AppAccess } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'nxtag-preview-'))
  const worktree = mkdtempSync(join(tmpdir(), 'nxtag-preview-wt-'))
  const id = previewId(worktree)
  const base = previewBase(id)
  const real = createAccess({ dataDir })
  const access = opts.wrap ? opts.wrap(real) : real
  const procs = {
    list: async () => [{ id: 'p1', label: `preview-cards ${worktree}`, status: 'up', port: fakePort, startedAt: Date.now(), cmd: `NXT_APP_ROOT='${worktree}' NXTAG_PREVIEW_BASE='${base}' exec vite` }],
    get: async () => null,
    start: async () => assert.fail('não devia subir outro Vite'),
    stopView: async () => undefined,
  }
  const ctx = { cfg: { port: 4748 }, roots: { app: '/main/app', mastra: '/m', agents: '/g' }, dataDir, access, procs } as unknown as AppContext
  const { app } = await createApp(ctx, { featuresDir: FEATURES })
  // run e trabalho mínimos (as features de verdade ficam fora deste teste)
  app.get('/api/runs/:id', need('ver'), (c) => c.json({ id: c.req.param('id'), source: { kind: 'worktree', workId: 'w1' } }))
  app.get('/api/works/:id', need('ver'), (c) => c.json({ id: 'w1', worktrees: [{ repo: 'app', path: worktree }] }))
  await register(app, ctx)
  const mint = async (input: { role?: string; capabilities?: string[] }) => access.store.create({ name: 'teste', ...input })
  return { app, access, id, base, worktree, mint }
}

const cookieOf = (res: Response) => {
  const raw = res.headers.get('set-cookie') ?? ''
  const m = new RegExp(`${PREVIEW_COOKIE}=([^;]+)`).exec(raw)
  return { raw, value: m?.[1] ?? null }
}

test('GET /api/preview/cards devolve a URL relativa /preview/<id>/ e o cookie do iframe (HttpOnly, Path=/preview/)', async () => {
  const t = await boot()
  const { token } = await t.mint({ role: 'leitura' })
  const res = await t.app.request('/api/preview/cards?runId=r1', { headers: { 'x-nxtag-token': token } }, sock(TAILNET))
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.kind, 'worktree')
  assert.equal(body.url, t.base)
  assert.match(body.url, /^\/preview\/wt-[0-9a-f]{10}\/$/)
  assert.equal(body.ready, true)
  const ck = cookieOf(res)
  assert.ok(ck.value, 'cookie do preview')
  assert.notEqual(ck.value, token, 'o cookie é opaco, não o token')
  assert.match(ck.raw, /Path=\/preview\//)
  assert.match(ck.raw, /HttpOnly/)
  assert.match(ck.raw, /SameSite=Strict/)
})

test('proxy /preview/<id>/*: repassa para o Vite (caminho com a base), sem token, cookie nem header de proxy', async () => {
  const t = await boot()
  const { token } = await t.mint({ role: 'validador' })
  const cards = await t.app.request('/api/preview/cards?runId=r1', { headers: { 'x-nxtag-token': token } }, sock(TAILNET))
  const sid = cookieOf(cards).value
  seen.length = 0
  const res = await t.app.request(`${t.base}src/app.js?v=2`, { headers: { cookie: `${PREVIEW_COOKIE}=${sid}`, 'if-none-match': '"v0"', 'x-forwarded-for': TAILNET } }, sock('127.0.0.1'))
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/javascript')
  assert.equal(res.headers.get('etag'), '"v1"')
  assert.equal(res.headers.get('set-cookie'), null, 'cookie do Vite não volta')
  assert.equal(await res.text(), 'export const ok = 1\n')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, `${t.base}src/app.js?v=2`)
  assert.equal(seen[0].headers['if-none-match'], '"v0"')
  for (const h of ['cookie', 'x-nxtag-token', 'x-forwarded-for']) assert.equal(seen[0].headers[h], undefined, `${h} não vai para o Vite`)

  // página do run dentro do preview
  const page = await t.app.request(`${t.base}preview/runs/r1?day=1`, { headers: { cookie: `${PREVIEW_COOKIE}=${sid}` } }, sock(TAILNET))
  assert.equal(page.status, 200)
  assert.match(await page.text(), /preview \/preview\/wt-[0-9a-f]+\/preview\/runs\/r1\?day=1/)
})

test('preview negado sem acesso: sem token de fora, via proxy do Tailscale, cookie inventado ou token revogado', async () => {
  const t = await boot()
  const path = `${t.base}index.html`
  seen.length = 0
  // de fora da máquina, sem nada
  assert.equal((await t.app.request(path, {}, sock(TAILNET))).status, 401)
  // `tailscale serve` encaminha de 127.0.0.1, mas com header de proxy: não é loopback
  assert.equal((await t.app.request(path, { headers: { 'x-forwarded-for': TAILNET, 'tailscale-user-login': 'x@y' } }, sock('127.0.0.1'))).status, 401)
  // cookie que o servidor não emitiu
  assert.equal((await t.app.request(path, { headers: { cookie: `${PREVIEW_COOKIE}=inventado` } }, sock(TAILNET))).status, 401)
  // token revogado: o cookie para de valer no pedido seguinte
  const { token, record } = await t.mint({ role: 'leitura' })
  const sid = cookieOf(await t.app.request('/api/preview/cards?runId=r1', { headers: { 'x-nxtag-token': token } }, sock(TAILNET))).value
  seen.length = 0
  assert.equal((await t.app.request(path, { headers: { cookie: `${PREVIEW_COOKIE}=${sid}` } }, sock(TAILNET))).status, 200)
  await t.access.store.revoke(record.id, { by: 'teste' })
  const revoked = await t.app.request(path, { headers: { cookie: `${PREVIEW_COOKIE}=${sid}` } }, sock(TAILNET))
  assert.equal(revoked.status, 401)
  assert.equal((await revoked.json()).code, 'revoked')
  assert.equal(seen.length, 1, 'só o pedido autorizado chegou ao Vite')
  // loopback de verdade sem token: operador (uso local continua sem atrito)
  assert.equal((await t.app.request(path, {}, sock('127.0.0.1'))).status, 200)
})

test('preview negado sem a capacidade ver (403) — a rota do proxy declara `ver`', async () => {
  // todo token do app traz `ver` (papel ou avulso); para provar o 403, um middleware que
  // entrega um principal só com `feedback`
  const t = await boot({
    wrap: (a) => ({
      ...a,
      mw: Object.assign(async (c: Context, next: Next) => {
        c.set('principal', { id: 'x', name: 'sem ver', role: null, caps: ['feedback'], via: 'token', from: {} })
        await next()
      }, a.mw) as unknown as AppAccess['mw'],
    }),
  })
  assert.deepEqual(routeCaps(t.app)['GET /preview/:id{wt-[0-9a-f]{10}}/*'], ['ver'])
  seen.length = 0
  const res = await t.app.request(`${t.base}index.html`, {}, sock(TAILNET))
  assert.equal(res.status, 403)
  assert.equal((await res.json()).missing, 'ver')
  assert.equal(seen.length, 0, 'nada chega ao Vite')
})

test('id de preview desconhecido ou fora do formato', async () => {
  const t = await boot()
  const res = await t.app.request('/preview/wt-0000000000/', {}, sock('127.0.0.1'))
  assert.equal(res.status, 404)
  assert.match((await res.json()).error, /não está no ar/)
  // `/preview/runs/:id` é rota do web (não é proxy)
  assert.equal((await t.app.request('/preview/runs/r1', {}, sock('127.0.0.1'))).status, 404)
})

test('proxy do preview: tira só o token e não reescreve flags do Vite (?import&raw)', async () => {
  const { withoutToken } = await import('./routes.js')
  assert.equal(withoutToken('?import&raw'), '?import&raw')
  assert.equal(withoutToken('?token=abc&import&raw'), '?import&raw')
  assert.equal(withoutToken('?v=1&token=abc'), '?v=1')
  assert.equal(withoutToken('?token=abc'), '')
  assert.equal(withoutToken(''), '')
})
