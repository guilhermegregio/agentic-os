import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import type { AppContext } from './context.js'
import { qrText, remoteInfo, render } from './remote-info.js'
import { CACHE_IMMUTABLE, CACHE_NONE } from './web.js'

const FEATURES = fileURLToPath(new URL('./__fixtures__/server/', import.meta.url))
const sock = (ip: string) => ({ incoming: { socket: { remoteAddress: ip } } })
const TAILNET = '100.64.0.7'
const INDEX = '<!doctype html><div id="root"></div><script type="module" src="/assets/index-abc123.js"></script>'

function dist() {
  const parent = mkdtempSync(join(tmpdir(), 'nxtag-web-'))
  writeFileSync(join(parent, 'segredo.txt'), 'SEGREDO')
  const dir = join(parent, 'dist')
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), INDEX)
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1)\n')
  writeFileSync(join(dir, 'assets', 'font-x.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32]))
  writeFileSync(join(dir, 'favicon.svg'), '<svg/>')
  return dir
}

async function boot(webDist: string | null) {
  const ctx = { roots: { app: '/a', mastra: '/m', agents: '/g' }, dataDir: mkdtempSync(join(tmpdir(), 'nxtag-web-')) } as unknown as AppContext
  return (await createApp(ctx, { featuresDir: FEATURES, webDist })).app
}

test('web/dist na mesma porta: index sem cache, assets com cache longo e tipo certo', async () => {
  const app = await boot(dist())
  const root = await app.request('/', {}, sock(TAILNET))
  assert.equal(root.status, 200)
  assert.match(root.headers.get('content-type') ?? '', /^text\/html/)
  assert.equal(root.headers.get('cache-control'), CACHE_NONE)
  assert.equal(await root.text(), INDEX)

  const js = await app.request('/assets/index-abc123.js', {}, sock(TAILNET))
  assert.equal(js.status, 200)
  assert.match(js.headers.get('content-type') ?? '', /^text\/javascript/)
  assert.equal(js.headers.get('cache-control'), CACHE_IMMUTABLE)
  assert.equal(await js.text(), 'console.log(1)\n')

  const font = await app.request('/assets/font-x.woff2', {}, sock(TAILNET))
  assert.equal(font.headers.get('content-type'), 'font/woff2')

  const icon = await app.request('/favicon.svg', {}, sock(TAILNET))
  assert.equal(icon.headers.get('content-type'), 'image/svg+xml')
  assert.equal(icon.headers.get('cache-control'), CACHE_NONE)
})

test('fallback de SPA: rota do app abre o index; /api e /assets que não existem não', async () => {
  const app = await boot(dist())
  // web público (a tela Entrar precisa abrir sem token), mesmo de fora da máquina
  for (const path of ['/runs/run-1', '/works/w1/chat', '/acessos', '/entrar?qr=abc', '/preview/runs/r1?day=2']) {
    const r = await app.request(path, {}, sock(TAILNET))
    assert.equal(r.status, 200, path)
    assert.equal(r.headers.get('cache-control'), CACHE_NONE, path)
    assert.equal(await r.text(), INDEX, path)
  }
  // a API continua com a autorização dela, e 404 JSON quando a rota não existe
  assert.equal((await app.request('/api/health', {}, sock(TAILNET))).status, 401)
  const missing = await app.request('/api/nao-existe', {}, sock('127.0.0.1'))
  assert.equal(missing.status, 404)
  assert.match((await missing.json()).error, /rota não encontrada/)
  // asset inexistente: 404, nunca HTML no lugar do JS
  const asset = await app.request('/assets/sumiu-999.js', {}, sock(TAILNET))
  assert.equal(asset.status, 404)
  // não sai da pasta do dist
  for (const path of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/assets/..%2f..%2fsegredo.txt', '/x/..%2f..%2fsegredo.txt'])
    assert.doesNotMatch(await (await app.request(path, {}, sock(TAILNET))).text(), /SEGREDO/, path)
})

test('sem web/dist buildado: só a API (o dev segue com o Vite)', async () => {
  const app = await boot(mkdtempSync(join(tmpdir(), 'nxtag-web-vazio-')))
  assert.equal((await app.request('/', {}, sock('127.0.0.1'))).status, 404)
  assert.equal((await app.request('/api/health', {}, sock('127.0.0.1'))).status, 200)
})

test('remote-info: URLs da tailnet, comando do tailscale serve e QR sem token', () => {
  const run = (args: string[]) =>
    args[0] === 'ip' ? '100.97.1.2\n' : JSON.stringify({ Self: { DNSName: 'maquina.tail123.ts.net.' }, CurrentTailnet: { MagicDNSEnabled: true } })
  const info = remoteInfo(4748, run)
  assert.equal(info.ip, '100.97.1.2')
  assert.equal(info.url, 'https://maquina.tail123.ts.net/')
  assert.equal(info.serveCommand, 'tailscale serve --bg --https=443 http://127.0.0.1:4748')
  assert.deepEqual(info.problems, [])
  const out = render(info, qrText([[true, false], [false, true]]))
  assert.match(out, /tailscale serve --bg --https=443 http:\/\/127\.0\.0\.1:4748/)
  assert.match(out, /https:\/\/maquina\.tail123\.ts\.net\//)
  assert.match(out, /http:\/\/100\.97\.1\.2:4748\//)
  assert.doesNotMatch(out, /token=|nxtag_[A-Za-z0-9]/)
  assert.doesNotMatch(out, /funnel/i)

  // sem Tailscale: explica, sem URL nem QR
  const off = remoteInfo(4748, () => {
    throw new Error('tailscale: not running')
  })
  assert.equal(off.url, null)
  assert.match(off.problems.join(' '), /tailscale up/)
  assert.doesNotMatch(render(off, null), /QR/)
})

test('QR em texto: margem de 4 módulos e meio-bloco por par de linhas', () => {
  const m = Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => (x + y) % 2 === 0))
  const lines = qrText(m).split('\n')
  assert.equal(lines.length, Math.ceil((21 + 8) / 2))
  assert.ok(lines.every((l) => [...l].length === 21 + 8))
  assert.equal(lines[0], '█'.repeat(29))
})
