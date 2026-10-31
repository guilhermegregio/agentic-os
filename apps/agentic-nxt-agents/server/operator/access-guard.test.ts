import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { SessionManager } from '@agentic-os/agent-runtime'
import { configureDevtools, worktrees } from '@agentic-os/devtools'
import type { Roots } from '@agentic-os/nxt-domain'
import { createAccess } from '../access/access.js'
import { mount } from '../works/routes.js'
import { WorksService } from '../works/service.js'
import { WorkStore } from '../works/store.js'
import { GUARD_PREFIX } from './guard.js'

/**
 * Regressão: o papel de quem abre a sessão não muda o guard. Um admin (que tem `deploy`)
 * pede o ajuste pela API; a sessão do operador nasce com o mesmo guard de sempre e
 * deploy/push continuam negados. O assistente chama a API como operador, nunca admin.
 */

const sh = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' })

type Guard = (t: string, i: Record<string, unknown>) => string | null
type Created = { cwd: string; prompt?: string; systemPromptAppend?: string; guard?: Guard }

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'nxtag-guard-access-'))
  const roots: Roots = { app: join(root, 'nxt-app-workout'), mastra: join(root, 'nxtapp-vps'), agents: join(root, 'nxt-training-agents') }
  for (const r of Object.values(roots)) {
    mkdirSync(r)
    sh(r, 'init', '-q')
    writeFileSync(join(r, 'README.md'), 'main\n')
    sh(r, 'add', '.')
    sh(r, 'commit', '-qm', 'init')
  }
  const data = join(root, 'data')
  configureDevtools({ resolver: { list: async () => [] }, dataDir: data, cacheDir: join(root, 'cache'), procsDir: join(root, 'procs'), worktreesDir: join(root, 'worktrees'), maxProcs: 1, nxTimeoutMs: 1000 })

  const created: Created[] = []
  const live = new Map<string, unknown>()
  const sessions = {
    create(o: Created) {
      const id = `s${created.length + 1}`
      const s = { id, cwd: o.cwd, state: 'idle', model: 'fake', lastSeq: 0, send: async () => {}, subscribe: () => () => {}, pendingPermissions: () => [], resolvePermission: () => false, interrupt: async () => {} }
      created.push(o)
      live.set(id, s)
      return s
    },
    get: (id: string) => live.get(id),
    stored: () => undefined,
    revive: () => undefined,
    close: () => {},
  } as unknown as SessionManager

  const access = createAccess({ dataDir: data, envToken: 'legado-admin' })
  const store = new WorkStore(data)
  const svc = new WorksService({
    store,
    roots,
    kbVault: 'nxt',
    operatorName: 'Guilherme',
    operator: {
      sessions,
      dataDir: data,
      roots,
      apiBase: 'http://127.0.0.1:4748',
      token: access.operatorToken,
      worktreesOf: (id) => store.peek(id)?.worktrees.map((w) => w.path) ?? [],
      knowledge: '# operador',
    },
    plans: async () => [],
    activity: async () => undefined,
    kbDev: async () => ({ ok: true, output: 'ok' }),
    readEvents: async () => [],
    worktrees: { create: (i) => worktrees.create(i), remove: (r, p, o) => worktrees.remove(r, p, o) },
    install: false,
    pairing: async () => ({ impact: [], blockers: [] }),
  })
  const app = new Hono()
  access.install(app)
  mount(app, svc)
  return { app, access, created, roots }
}

const remote = { incoming: { socket: { remoteAddress: '100.64.0.9' } } }

const DENIED = ['make deploy-mastra', 'git push', 'git push origin main', 'cd ~/code/nxtapp-vps && make deploy-mastra', "bash -c 'git push --force'", 'make seed-skills-prod', 'supabase db push', 'mastra deploy', 'fly deploy']

test('sessão aberta por um admin continua com deploy e push negados pelo guard', async () => {
  const t = setup()
  const { token: admin } = await t.access.store.create({ name: 'Admin', role: 'admin' })

  const r = await t.app.request(
    '/api/works',
    { method: 'POST', headers: { 'x-nxtag-token': admin, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'na semana 3 do avançado com lesão de ombro ainda aparece desenvolvimento' }) },
    remote,
  )
  assert.equal(r.status, 200, await r.clone().text())
  assert.equal(t.created.length, 1, 'a sessão do operador abriu')
  const s = t.created[0]
  assert.ok(s.guard, 'a sessão nasce com o guard')
  for (const cmd of DENIED) {
    const why = s.guard!('Bash', { command: cmd })
    assert.ok(why?.startsWith(GUARD_PREFIX), `${cmd} → ${why}`)
  }
  // o mesmo guard vale para o legado (NXTAG_TOKEN = admin) e para o loopback
  assert.ok(s.guard!('Bash', { command: 'ls' }) === null)

  // o assistente recebe o token de operador — nem o do admin, nem o NXTAG_TOKEN
  assert.ok(s.systemPromptAppend?.includes(t.access.operatorToken))
  assert.ok(!s.systemPromptAppend?.includes(admin))
  assert.ok(!s.systemPromptAppend?.includes('legado-admin'))

  // e pela API o assistente não "marca como no ar" (deploy) nem gerencia acessos
  const { id } = await r.json()
  const pub = await t.app.request(`/api/works/${id}/publish`, { method: 'POST', headers: { 'x-nxtag-token': t.access.operatorToken } }, remote)
  assert.equal(pub.status, 403)
  assert.equal((await pub.json()).missing, 'deploy')
  assert.ok(t.access.audit.tail(50).some((e) => !e.ok && e.name === 'assistente' && e.action === `POST /api/works/${id}/publish`))
})
