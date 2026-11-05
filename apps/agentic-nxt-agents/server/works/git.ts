import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { RepoKey } from '@agentic-os/nxt-domain'
import type { DiffFile, Worktree } from './types.js'

const run = promisify(execFile)

/** "No ar" = a branch `main` de cada repo NXT. */
export const MAIN = 'main'

/** git só leitura: `--no-optional-locks` para nem o `status` mexer no índice do repo. */
export const git = (cwd: string, args: string[], timeout = 15_000) =>
  run('git', ['--no-optional-locks', '-C', cwd, ...args], { encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 }).then((r) => r.stdout)

const lines = (s: string) => s.split('\n').filter(Boolean)

/** Commits de `branch` que ainda não estão na main do repo. */
export async function commitsAhead(repo: string, branch: string): Promise<number> {
  return Number((await git(repo, ['rev-list', '--count', `${MAIN}..${branch}`])).trim()) || 0
}

/**
 * A branch já está "no ar"? Contida na main (merge comum/fast-forward) ou com todos
 * os commits equivalentes lá (`git cherry` sem `+`: rebase/cherry-pick).
 */
export async function isMerged(repo: string, branch: string): Promise<boolean> {
  try {
    await git(repo, ['merge-base', '--is-ancestor', branch, MAIN])
    return true
  } catch {
    try {
      return !lines(await git(repo, ['cherry', MAIN, branch])).some((l) => l.startsWith('+'))
    } catch {
      return false
    }
  }
}

/** Caminho do worktree que está em `branch` neste repo, se houver. */
export async function worktreeOn(repo: string, branch: string): Promise<string | null> {
  try {
    let path: string | null = null
    for (const l of lines(await git(repo, ['worktree', 'list', '--porcelain']))) {
      if (l.startsWith('worktree ')) path = l.slice(9)
      else if (l === `branch refs/heads/${branch}`) return path
    }
  } catch {
    /* repo ausente */
  }
  return null
}

/** Arquivos alterados no worktree desde a base (commits + não commitado + novos). */
export async function changedFiles(path: string): Promise<DiffFile[]> {
  const base = (await git(path, ['merge-base', MAIN, 'HEAD'])).trim()
  const [numstat, names, untracked] = await Promise.all([
    git(path, ['diff', '--numstat', base]),
    git(path, ['diff', '--name-status', '--no-renames', base]),
    git(path, ['ls-files', '--others', '--exclude-standard']),
  ])
  const status = new Map(lines(names).map((l) => [l.slice(2), (l[0] === 'A' || l[0] === 'D' ? l[0] : 'M') as DiffFile['status']]))
  const files: DiffFile[] = lines(numstat).map((l) => {
    const [ins, del, ...p] = l.split('\t')
    const path = p.join('\t')
    return { path, insertions: Number(ins) || 0, deletions: Number(del) || 0, status: status.get(path) ?? 'M' }
  })
  for (const f of lines(untracked)) if (!files.some((x) => x.path === f)) files.push({ path: f, insertions: 0, deletions: 0, status: 'A' })
  return files
}

/** Estado de um worktree do trabalho para os detalhes técnicos. */
export async function worktreeInfo(repo: RepoKey, path: string): Promise<Worktree & { files: DiffFile[]; head: string | null }> {
  const empty = { repo, path, branch: '?', base: `${MAIN}@?`, ahead: 0, behind: 0, dirty: 0, diff: { files: 0, insertions: 0, deletions: 0, top: [] }, files: [], head: null }
  try {
    const [branch, head, base, counts, status] = await Promise.all([
      git(path, ['rev-parse', '--abbrev-ref', 'HEAD']),
      git(path, ['rev-parse', 'HEAD']),
      git(path, ['merge-base', MAIN, 'HEAD']),
      git(path, ['rev-list', '--left-right', '--count', `${MAIN}...HEAD`]),
      git(path, ['status', '--porcelain']),
    ])
    const [behind, ahead] = counts.trim().split(/\s+/).map(Number)
    const files = await changedFiles(path)
    const top = [...files].sort((a, b) => b.insertions + b.deletions - (a.insertions + a.deletions)).slice(0, 8)
    return {
      repo,
      path,
      branch: branch.trim(),
      base: `${MAIN}@${base.trim().slice(0, 7)}`,
      ahead: ahead || 0,
      behind: behind || 0,
      dirty: lines(status).length,
      diff: {
        files: files.length,
        insertions: files.reduce((a, f) => a + f.insertions, 0),
        deletions: files.reduce((a, f) => a + f.deletions, 0),
        top,
      },
      files,
      head: head.trim(),
    }
  } catch {
    return empty
  }
}

/** `git status --porcelain` da main: o "antes/depois" que prova que a main ficou intacta. */
export async function mainStatus(repo: string): Promise<string[]> {
  try {
    return lines(await git(repo, ['status', '--porcelain']))
  } catch {
    return []
  }
}

/**
 * Quando foi a última alteração no worktree: o mais recente entre o último commit à
 * frente da main e o `mtime` de cada arquivo não commitado (novo, alterado; o apagado
 * conta pela pasta onde estava). `undefined` sem nenhuma alteração.
 */
export async function lastChangeOf(path: string): Promise<string | undefined> {
  try {
    const [log, status] = await Promise.all([
      git(path, ['log', '-1', '--format=%cI', `${MAIN}..HEAD`]),
      git(path, ['status', '--porcelain', '-z', '--untracked-files=all', '--no-renames']),
    ])
    // o git guarda o commit em segundos: conta o fim do segundo (na dúvida, a alteração é depois do teste)
    let at = log.trim() ? (Date.parse(log.trim()) || 0) + 999 : 0
    const files = status.split('\0').filter(Boolean).slice(0, 2000).map((e) => join(path, e.slice(3)))
    const times = await Promise.all(files.map((f) => stat(f).catch(() => stat(dirname(f))).then((s) => s.mtimeMs, () => 0)))
    for (const t of times) at = Math.max(at, t)
    return at ? new Date(at).toISOString() : undefined
  } catch {
    return undefined
  }
}
