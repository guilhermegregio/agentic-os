// Leitura git dos repos NXT (main e worktrees). Só comandos que não escrevem:
// `--no-optional-locks` impede até o `status` de atualizar o índice.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

export async function git(root: string, args: string[]): Promise<string | null> {
  try {
    const r = await run('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', timeout: 10_000 })
    return r.stdout
  } catch {
    return null
  }
}

const lines = (s: string | null) => (s ?? '').split('\n').filter(Boolean)

/** Ref da main do repo: `main`, senão `master`, senão o HEAD do checkout. */
async function mainRef(root: string): Promise<string> {
  for (const ref of ['main', 'master']) if ((await git(root, ['rev-parse', '--verify', '--quiet', ref])) !== null) return ref
  return 'HEAD'
}

/** Último commit da main que tocou `paths` (sem paths: o último da main). */
export async function lastCommit(root: string, paths: string[] = []): Promise<{ sha: string; at: string } | null> {
  const out = await git(root, ['log', '-1', '--format=%h%x09%cI', await mainRef(root), '--', ...paths])
  const [sha, at] = (out ?? '').trim().split('\t')
  return sha && at ? { sha, at } : null
}

/** Arquivos que um worktree mudou em relação à main: commits à frente + alterações não commitadas. */
export async function changedFiles(root: string): Promise<string[]> {
  const base = await git(root, ['merge-base', 'HEAD', await mainRef(root)])
  const committed = base ? lines(await git(root, ['diff', '--name-only', base.trim(), 'HEAD'])) : []
  // porcelain: "XY caminho" ou "XY de -> para"
  const pending = lines(await git(root, ['status', '--porcelain'])).map((l) => l.slice(3).split(' -> ').pop()!.replace(/^"|"$/g, ''))
  return [...new Set([...committed, ...pending])]
}
