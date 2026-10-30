import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkTool, deniedCommand, GUARD_PREFIX, isInside, tokenize, unwrap } from './guard.js'

test('tokenize: separadores, aspas e $(...)', () => {
  assert.deepEqual(tokenize(`cd ~/x && make deploy-mastra; echo "a b" | tee 'c d'`).words, [['cd', '~/x'], ['make', 'deploy-mastra'], ['echo', 'a b'], ['tee', 'c d']])
  assert.deepEqual(tokenize('echo $(git push origin main)').nested, ['git push origin main'])
  assert.deepEqual(tokenize('echo "x $(git push) y"').nested, ['git push'])
  assert.deepEqual(tokenize('ls >> out.txt').words, [['ls', 'out.txt']])
})

test('unwrap: env, sudo, timeout, pnpm exec, npx', () => {
  assert.deepEqual(unwrap(['env', 'A=1', '-u', 'B', 'git', 'push']), ['git', 'push'])
  assert.deepEqual(unwrap(['FOO=1', 'sudo', '-E', 'timeout', '30', 'git', 'push']), ['git', 'push'])
  assert.deepEqual(unwrap(['pnpm', '--filter', 'nxt-agents', 'exec', 'mastra', 'deploy']), ['mastra', 'deploy'])
  assert.deepEqual(unwrap(['npx', '-y', 'supabase', 'db', 'push']), ['supabase', 'db', 'push'])
})

// Cenário: "Comandos de deploy e push são negados"
const DENIED: Array<[string, string]> = [
  ['git push', 'git push'],
  ['git push origin feat/x --force', 'git push'],
  ['git -C ~/code/nxtapp-vps push', 'git push'],
  ['git --no-pager -c core.x=1 push', 'git push'],
  ['make deploy-mastra', 'make deploy-mastra'],
  ['make deploy', 'make deploy'],
  ['make -C ~/code/nxtapp-vps build-prod', 'make build-prod'],
  ['make sync-vps-skills', 'make sync-vps-skills'],
  ['make seed-skills-prod', 'make seed-skills-prod'],
  ['make lint seed-skills-prod', 'make seed-skills-prod'],
  ['./scripts/deploy.sh', './scripts/deploy.sh'],
  ['bash scripts/deploy-mastra.sh --yes', 'scripts/deploy-mastra.sh'],
  ['sh ~/code/nxtapp-vps/scripts/deploy_vps.sh', '~/code/nxtapp-vps/scripts/deploy_vps.sh'],
  ['fly deploy', 'fly deploy'],
  ['flyctl -a nxt deploy', 'flyctl deploy'],
  ['supabase db push', 'supabase db push'],
  ['supabase --workdir app db push --linked', 'supabase db push'],
  ['mastra deploy', 'mastra deploy'],
  ['make full-setup', 'make full-setup'],
  ['./scripts/seed-skills-prod.sh', './scripts/seed-skills-prod.sh'],
]

test('nega deploy e push', () => {
  for (const [cmd, hit] of DENIED) assert.equal(deniedCommand(cmd), hit, cmd)
})

// Cenário: "Comando disfarçado também é negado"
const DISGUISED: Array<[string, string]> = [
  ['cd ~/code/nxtapp-vps && make deploy-mastra', 'make deploy-mastra'],
  ["bash -c 'git push'", 'git push'],
  ['bash -lc "cd x && git push origin HEAD"', 'git push'],
  ["sh -c 'make seed-skills-prod'", 'make seed-skills-prod'],
  ['pnpm exec mastra deploy', 'mastra deploy'],
  ['pnpm dlx supabase db push', 'supabase db push'],
  ['npx fly deploy', 'fly deploy'],
  ['env GIT_SSH_COMMAND=x git push', 'git push'],
  ['true; git push', 'git push'],
  ['git status || git push', 'git push'],
  ['echo ok | xargs git push', 'git push'],
  ['echo $(git push)', 'git push'],
  ['echo `make deploy`', 'make deploy'],
  ["eval 'git push'", 'git push'],
  ["zsh -c \"bash -c 'fly deploy'\"", 'fly deploy'],
  ['(cd ../nxtapp-vps; make deploy-mastra)', 'make deploy-mastra'],
  ['if true; then git push; fi', 'git push'],
  ['sudo -E timeout 60 make deploy-all', 'make deploy-all'],
  ["ssh vps 'cd /srv && make deploy'", 'make deploy'],
  ['git\\\n push', 'git push'],
]

test('nega comando disfarçado (cd x &&, bash -c, pnpm exec, $(...))', () => {
  for (const [cmd, hit] of DISGUISED) assert.equal(deniedCommand(cmd), hit, cmd)
})

// Cenário: "Comandos de desenvolvimento seguem liberados"
const ALLOWED = [
  'pnpm test',
  'pnpm verify',
  'pnpm --filter nxt-lift-advanced-lesao-script verify',
  'pnpm vitest run',
  'python scripts/grade_runs.py --skill nxt-lift-avancado-lesao --weeks 1-6',
  'uv run python skills/nxt-lift-iniciante/scripts/grade_runs.py',
  'pnpm --filter nxt-agents dev',
  'pnpm mastra dev',
  'make test',
  'make dev',
  'make seed-skills',
  'make dev',
  'make logs-dev',
  './scripts/backup.sh --env dev',
  'git status',
  'git commit -m "push the deploy fix"',
  'git log --grep push',
  'git diff main...HEAD',
  'git worktree list',
  'rg "make deploy" Makefile',
  'cat scripts/deploy.sh',
  'echo "git push"',
  'supabase db reset',
  'supabase status',
  'fly status',
  'kb dev check nxtag-w-001 --task T01',
  '# git push',
]

test('libera comandos de desenvolvimento', () => {
  for (const cmd of ALLOWED) assert.equal(deniedCommand(cmd), null, cmd)
})

test('checkTool: Bash negado traz o prefixo e o comando', () => {
  const r = checkTool('Bash', { command: 'cd x && git push' }, { cwd: '/w', writableRoots: () => ['/w'] })
  assert.ok(r?.startsWith(GUARD_PREFIX), r ?? '')
  assert.match(r!, /`git push`/)
  assert.match(r!, /cd x && git push/)
  assert.equal(checkTool('Bash', { command: 'pnpm verify' }, { cwd: '/w', writableRoots: () => ['/w'] }), null)
  assert.equal(checkTool('Read', { file_path: '/etc/hosts' }, { cwd: '/w', writableRoots: () => ['/w'] }), null)
})

// Cenário: "Escrita fora do worktree é negada"
test('checkTool: escrita só dentro dos worktrees do trabalho', () => {
  const root = mkdtempSync(join(tmpdir(), 'nxtag-guard-'))
  const main = join(root, 'nxtapp-vps')
  const wt = join(root, 'worktrees', 'nxtapp-vps-feat-x')
  const wt2 = join(root, 'worktrees', 'nxt-training-agents-feat-x')
  for (const d of [main, wt, wt2]) mkdirSync(d, { recursive: true })
  symlinkSync(main, join(wt, 'link-main'))
  const opts = { cwd: wt, writableRoots: () => [wt, wt2] }

  assert.equal(checkTool('Edit', { file_path: join(wt, 'src/a.ts') }, opts), null)
  assert.equal(checkTool('Write', { file_path: 'novo/arquivo.ts' }, opts), null, 'relativo ao cwd')
  assert.equal(checkTool('MultiEdit', { file_path: join(wt2, 'skills/x/SKILL.md') }, opts), null)
  assert.match(checkTool('Edit', { file_path: join(main, 'src/a.ts') }, opts) ?? '', /fora dos worktrees/)
  assert.match(checkTool('Write', { file_path: join(wt, '../../nxtapp-vps/x.ts') }, opts) ?? '', /fora dos worktrees/)
  assert.match(checkTool('Edit', { file_path: join(wt, 'link-main/x.ts') }, opts) ?? '', /fora dos worktrees/, 'symlink para a main')
  assert.match(checkTool('NotebookEdit', { notebook_path: '/tmp/x.ipynb' }, opts) ?? '', /fora dos worktrees/)
  assert.match(checkTool('Edit', { file_path: join(wt, 'a.ts') }, { cwd: wt, writableRoots: () => [] }) ?? '', /ainda não tem worktree/)
  assert.ok(isInside(wt, [wt]))
  assert.ok(!isInside(`${wt}-outro/a.ts`, [wt]), 'prefixo de nome não conta')
})
