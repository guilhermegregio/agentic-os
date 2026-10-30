import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { nxtDomainConfig } from './config.js'

const run = promisify(execFile)

/** Os 3 repos da NXT: app (nxt-app-workout), mastra (nxtapp-vps) e agents (nxt-training-agents). */
export type RepoKey = 'app' | 'mastra' | 'agents'
export type Roots = Record<RepoKey, string>

export const REPO_KEYS: RepoKey[] = ['app', 'mastra', 'agents']

/** Nome do repo (pasta em `~/code` e prefixo do worktree no layout do `wtree`). */
export const REPO_NAMES: Record<RepoKey, string> = {
  app: 'nxt-app-workout',
  mastra: 'nxtapp-vps',
  agents: 'nxt-training-agents',
}

/** Raízes da main num diretório de código (`<codeDir>/<repo>`). */
export function defaultRoots(codeDir: string): Roots {
  return { app: join(codeDir, REPO_NAMES.app), mastra: join(codeDir, REPO_NAMES.mastra), agents: join(codeDir, REPO_NAMES.agents) }
}

/** Caminho do worktree no layout do `wtree`: `<dir>/<repo>-<branch>` (barra vira hífen). */
export function worktreeRoot(worktreesDir: string, repo: RepoKey, branch: string): string {
  return join(worktreesDir, `${REPO_NAMES[repo]}-${branch.replaceAll('/', '-')}`)
}

/**
 * Raízes efetivas: a main de cada repo (da config ou de `base`), sobrescrita repo a
 * repo pelo que o chamador passar — tipicamente os worktrees de um trabalho.
 */
export function resolveRoots(overrides: Partial<Roots> = {}, base: Roots = nxtDomainConfig().roots): Roots {
  const out = { ...base }
  for (const k of REPO_KEYS) if (overrides[k]) out[k] = overrides[k]!
  return out
}

export interface GitInfo {
  root: string
  branch: string | null
  sha: string | null
  dirty: boolean
  /** Arquivos alterados/não rastreados (`git status --porcelain`). */
  changes: string[]
}

const git = (root: string, args: string[]) =>
  // `--no-optional-locks`: o `status` não pode nem atualizar o índice do repo.
  run('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', timeout: 10_000 }).then((r) => r.stdout)

/** Branch, sha e sujeira de um repo (main ou worktree). Fora de um repo git: tudo `null`. */
export async function gitInfo(root: string): Promise<GitInfo> {
  try {
    const [branch, sha, status] = await Promise.all([
      git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
      git(root, ['rev-parse', 'HEAD']),
      git(root, ['status', '--porcelain']),
    ])
    const changes = status.split('\n').filter(Boolean)
    return { root, branch: branch.trim(), sha: sha.trim(), dirty: changes.length > 0, changes }
  } catch {
    return { root, branch: null, sha: null, dirty: false, changes: [] }
  }
}

export async function gitInfos(roots: Roots): Promise<Record<RepoKey, GitInfo>> {
  const [app, mastra, agents] = await Promise.all(REPO_KEYS.map((k) => gitInfo(roots[k])))
  return { app, mastra, agents }
}
