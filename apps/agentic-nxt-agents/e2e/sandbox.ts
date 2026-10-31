// Sandbox do e2e: "mains" dos repos NXT descartáveis, para a suíte nunca escrever nos
// repos de verdade.
//
// - app (`nxt-app-workout`): fixture do nxt-domain (tem a preferência desencontrada de
//   Força para Corredores e as perguntas sem preferência), commitada como `main`;
// - mastra (`nxtapp-vps`) e agents (`nxt-training-agents`): `git clone --shared` das
//   mains reais (só leitura na origem; o remoto é removido para nada voltar para lá),
//   com os `node_modules` do Mastra linkados para o gerador por script rodar.
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_NAMES, type Roots } from '@agentic-os/nxt-domain'

const FIXTURES = fileURLToPath(new URL('../../../packages/nxt-domain/src/__fixtures__/', import.meta.url))

export const E2E_DIR = resolve(process.env.NXTAG_E2E_DIR ?? join(homedir(), 'code', '.scratchpad', 'agentic-nxt-agents-e2e'))
/** Mains reais lidas pelo sandbox (clone `--shared`, nunca escritas). */
export const REAL_CODE_DIR = resolve(process.env.NXTAG_E2E_SOURCE_DIR ?? join(homedir(), 'code'))

/** `node_modules` do Mastra que o gerador por script usa (zod do `apps/nxt-agents`). */
const MASTRA_MODULES = ['node_modules', 'apps/nxt-agents/node_modules']

export interface Sandbox {
  dir: string
  codeDir: string
  roots: Roots
  worktreesDir: string
  dataDir: string
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@local', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

export function sandboxPaths(dir = E2E_DIR): Sandbox {
  const codeDir = join(dir, 'code')
  return {
    dir,
    codeDir,
    roots: { app: join(codeDir, REPO_NAMES.app), mastra: join(codeDir, REPO_NAMES.mastra), agents: join(codeDir, REPO_NAMES.agents) },
    worktreesDir: join(codeDir, 'worktrees'),
    dataDir: join(dir, 'data'),
  }
}

/** `node_modules` linkados da main real (ignorados pelo git do sandbox, inclusive nos worktrees). */
export function linkMastraModules(target: string) {
  for (const rel of MASTRA_MODULES) {
    const src = join(REAL_CODE_DIR, REPO_NAMES.mastra, rel)
    const dst = join(target, rel)
    if (existsSync(src) && !existsSync(dst)) symlinkSync(src, dst)
  }
}

/** Recria o sandbox do zero. */
export function createSandbox(dir = E2E_DIR): Sandbox {
  const sb = sandboxPaths(dir)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(sb.codeDir, { recursive: true })
  mkdirSync(sb.dataDir, { recursive: true })

  cpSync(join(FIXTURES, 'app'), sb.roots.app, { recursive: true })
  git(sb.roots.app, 'init', '-q')
  git(sb.roots.app, 'add', '-A')
  git(sb.roots.app, 'commit', '-qm', 'fixture: app')

  for (const key of ['mastra', 'agents'] as const) {
    const src = join(REAL_CODE_DIR, REPO_NAMES[key])
    if (!existsSync(join(src, '.git'))) throw new Error(`e2e: ${src} não é um repo git (NXTAG_E2E_SOURCE_DIR)`)
    git(sb.codeDir, 'clone', '-q', '--shared', '--branch', 'main', src, sb.roots[key])
    git(sb.roots[key], 'remote', 'remove', 'origin')
    appendFileSync(join(sb.roots[key], '.git', 'info', 'exclude'), '\nnode_modules\n')
  }
  linkMastraModules(sb.roots.mastra)
  return sb
}

/** `git status --porcelain` + HEAD + branch + worktrees de cada main real (prova de que a suíte não escreveu lá). */
export function realMainsState(codeDir = REAL_CODE_DIR): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of Object.values(REPO_NAMES)) {
    const root = join(codeDir, name)
    if (!existsSync(root)) continue
    const g = (...a: string[]) => execFileSync('git', ['--no-optional-locks', '-C', root, ...a], { encoding: 'utf8' })
    out[name] = [g('rev-parse', 'HEAD').trim(), g('branch', '--show-current').trim(), g('status', '--porcelain'), g('worktree', 'list', '--porcelain')].join('\n')
  }
  return out
}
