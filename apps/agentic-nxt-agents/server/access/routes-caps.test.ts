import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import { createApp, discoverFeatures } from '../boot/app.js'
import { loadConfig, SERVER_DIR } from '../boot/config.js'
import type { AppContext } from '../boot/context.js'
import { need, routeCaps, routesWithoutCap } from './access.js'

/** Contexto mínimo: as features só guardam as dependências no `register` (nada roda até um pedido). */
function realCtx(): AppContext {
  const dataDir = mkdtempSync(join(tmpdir(), 'nxtag-routes-'))
  const cfg = loadConfig({ NXTAG_DATA_DIR: dataDir, NXTAG_CODE_DIR: join(dataDir, 'code') })
  const stub = new Proxy({}, { get: () => () => undefined })
  return {
    cfg,
    roots: cfg.repos,
    sessions: stub,
    procs: stub,
    kb: { vault: 'nxt', harness: stub, planops: stub, activity: stub, projectinfo: stub },
    dataDir,
  } as unknown as AppContext
}

/** O que cada rota exige. Rota nova sem estar aqui (ou sem capacidade) quebra o teste. */
const EXPECTED: Record<string, string> = {
  'GET /api/health': 'ver',
  // acessos
  'GET /api/access/me': 'auth',
  'POST /api/access/login': 'auth',
  'GET /api/access/tokens': 'acessos:gerenciar',
  'POST /api/access/tokens': 'acessos:gerenciar',
  'DELETE /api/access/tokens/:id': 'acessos:gerenciar',
  'POST /api/access/qr': 'acessos:gerenciar',
  'POST /api/access/qr/redeem': 'public',
  'GET /api/access/audit': 'acessos:gerenciar',
  // anexos (upload para o staging; prender ao pedido é dos trabalhos)
  'POST /api/attachments': 'anexos:enviar',
  'DELETE /api/attachments/:id': 'anexos:enviar',
  // publicar (receita fixa; dry-run para admin e operador; executar e desfazer só com deploy)
  'GET /api/deploy/status': 'ver',
  'GET /api/works/:id/publish/plan': 'ver',
  'POST /api/works/:id/publish/dry-run': 'trabalhos:operar',
  'POST /api/works/:id/publish/run': 'deploy',
  'POST /api/works/:id/publish/rollback': 'deploy',
  'GET /api/works/:id/publish/events': 'ver',
  // lab
  'GET /api/lab/catalog': 'ver',
  'GET /api/lab/targets': 'ver',
  'GET /api/lab/mastra': 'ver',
  'POST /api/lab/mastra/restart': 'lab:mastra',
  'POST /api/lab/mastra/stop': 'lab:mastra',
  'GET /api/lab/presets': 'ver',
  'POST /api/lab/presets': 'lab:script',
  'DELETE /api/lab/presets/:id': 'lab:script',
  'POST /api/lab/runs': 'dinâmica', // lab:script ou lab:mastra pelo alvo
  'GET /api/lab/compares': 'ver',
  'GET /api/lab/compares/:id': 'ver',
  'GET /api/cycles': 'ver',
  'GET /api/cycles/:id': 'ver',
  'GET /api/runs': 'ver',
  'GET /api/runs/:id': 'ver',
  // preview
  'GET /api/preview/cards': 'ver',
  'GET /api/preview/procs': 'ver',
  'DELETE /api/preview/procs/:id': 'lab:script',
  'GET /preview/:id{wt-[0-9a-f]{10}}/*': 'ver',
  // produtos
  'GET /api/products': 'ver',
  'GET /api/products/:id': 'ver',
  'POST /api/products/:id/simulate': 'ver', // só calcula o caminho, não muda nada
  'POST /api/products/:id/tests/run': 'lab:script',
  // qualidade
  'GET /api/runs/:id/validation': 'ver',
  'POST /api/runs/:id/validation': 'lab:script',
  'GET /api/runs/:id/feedback': 'ver',
  'POST /api/runs/:id/feedback': 'feedback',
  'GET /api/runs/:id/feedback/export': 'ver',
  'POST /api/runs/:id/feedback/send': 'feedback',
  'POST /api/runs/:id/rerun': 'dinâmica', // lab:script ou lab:mastra pelo alvo do run
  'GET /api/quality': 'ver',
  'GET /api/quality/jobs/:id': 'ver',
  'GET /api/quality/review': 'ver',
  'POST /api/quality/:action': 'dinâmica', // promote/snapshot: qualidade:promover; eval/review/verify: lab:script
  // rules (leitura; escrever = abrir trabalho `regras`)
  'GET /api/products/:id/rules': 'ver',
  'GET /api/catalog/exercises': 'ver',
  'POST /api/products/:id/rules/preview': 'regras:editar', // só calcula, não grava
  'POST /api/products/:id/rules/works': 'regras:editar+trabalhos:criar',
  'POST /api/products/:id/rules/consolidate': 'regras:editar+trabalhos:criar',
  'POST /api/products/:id/rules/align': 'regras:editar+trabalhos:criar',
  'GET /api/works/:id/rules-diff': 'ver',
  // sync
  'GET /api/sync': 'ver',
  'POST /api/sync/refresh': 'ver', // só relê (limpa o cache), não muda nada
  'POST /api/sync/works': 'trabalhos:criar',
  'GET /api/sync/questions/:product': 'ver',
  // trabalhos
  'GET /api/works': 'ver',
  'POST /api/works': 'trabalhos:criar',
  'GET /api/works/:id': 'ver',
  'POST /api/works/:id/prepare': 'trabalhos:operar',
  'POST /api/works/:id/session/messages': 'trabalhos:operar',
  'POST /api/works/:id/session/interrupt': 'trabalhos:operar',
  'POST /api/works/:id/session/config': 'trabalhos:operar',
  'POST /api/works/:id/session/permissions/:pid': 'trabalhos:operar',
  'GET /api/works/:id/session/events': 'ver',
  'POST /api/works/:id/proposal': 'trabalhos:operar', // o operador manda a proposta
  'POST /api/works/:id/proposal/accept': 'regras:editar',
  'POST /api/works/:id/proposal/revise': 'trabalhos:operar',
  'POST /api/works/:id/plan': 'trabalhos:operar', // o operador manda o plano
  'POST /api/works/:id/plan/approve': 'trabalhos:operar', // regras com anexos: também regras:editar (na rota)
  'POST /api/works/:id/plan/revise': 'trabalhos:operar',
  // produto novo (rascunho → trabalho novo-produto); anexo no pedido exige anexos:enviar
  'POST /api/products/drafts': 'produtos:criar',
  'GET /api/products/drafts/:id': 'ver',
  'POST /api/products/drafts/:id/recognized': 'trabalhos:operar',
  'POST /api/products/drafts/:id/rules': 'trabalhos:operar',
  'POST /api/products/drafts/:id/revise': 'produtos:criar',
  'POST /api/products/drafts/:id/accept': 'produtos:criar',
  'POST /api/works/:id/validate': 'trabalhos:operar',
  'POST /api/works/:id/publish': 'deploy', // "marcar como no ar"
  'POST /api/works/:id/close': 'trabalhos:operar',
}

test('toda rota registrada pelas features reais declara capacidade', async () => {
  const names = (await discoverFeatures(SERVER_DIR)).map((f) => f.name)
  assert.deepEqual(names, ['access', 'attachments', 'deploy', 'lab', 'preview', 'products', 'quality', 'rules', 'sync', 'works'])
  const { app, features } = await createApp(realCtx(), { featuresDir: SERVER_DIR })
  assert.deepEqual(features, names)
  assert.deepEqual(routesWithoutCap(app), [])
  const caps = Object.fromEntries(Object.entries(routeCaps(app)).map(([k, v]) => [k, v.join('+')]))
  assert.deepEqual(caps, EXPECTED)
  // GET só pede ver (ou é das rotas de acesso)
  for (const [k, v] of Object.entries(EXPECTED)) if (k.startsWith('GET ') && !k.startsWith('GET /api/access/')) assert.equal(v, 'ver', k)
})

test('rota sem capacidade derruba o boot (e o detector acha)', async () => {
  const app = new Hono()
  app.get('/api/a', need('ver'), (c) => c.text('a'))
  app.post('/api/b', (c) => c.text('b'))
  app.use('/api/*', async (_c, next) => next())
  assert.deepEqual(routesWithoutCap(app), ['POST /api/b'])
})

test('lab: gerar pelo Mastra pede lab:mastra; pelo script, lab:script (validador)', async () => {
  const ctx = realCtx()
  const { app, access } = await createApp(ctx, { featuresDir: SERVER_DIR })
  const { token } = await access.store.create({ name: 'val', role: 'validador' })
  const run = (kind: string) =>
    app.request(
      '/api/lab/runs',
      { method: 'POST', headers: { 'x-nxtag-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ target: { kind, id: 'x' } }) },
      { incoming: { socket: { remoteAddress: '100.64.0.9' } } },
    )
  const m = await run('mastra')
  assert.equal(m.status, 403)
  assert.equal((await m.json()).missing, 'lab:mastra')
  // pelo script passa da autorização (o erro, se houver, é do domínio, não 401/403)
  assert.ok(![401, 403].includes((await run('script')).status))
  // promover não
  const q = await app.request(
    '/api/quality/promote',
    { method: 'POST', headers: { 'x-nxtag-token': token, 'content-type': 'application/json' }, body: '{}' },
    { incoming: { socket: { remoteAddress: '100.64.0.9' } } },
  )
  assert.equal(q.status, 403)
  assert.equal((await q.json()).missing, 'qualidade:promover')
})
