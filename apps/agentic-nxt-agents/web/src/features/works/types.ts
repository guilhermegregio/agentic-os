import type { RepoKey } from '~/lib/types'

export type WorkKind = 'novo-agent' | 'atualizar-agent' | 'anamnese' | 'skill→script' | 'sync'
export type WorkStatus = 'working' | 'waiting-human' | 'idle' | 'stale' | 'ready-to-validate'

export type Work = {
  id: string
  title: string
  kind: WorkKind
  repos: RepoKey[]
  status: WorkStatus
  branch: string
  plan: { id: string; vault: string; tasksDone: number; tasksTotal: number }
  updatedAt: string
  lastMessage?: string
}

export type DiffFile = { path: string; insertions: number; deletions: number; status: 'M' | 'A' | 'D' }

export type Worktree = {
  repo: RepoKey
  path: string
  branch: string
  base: string
  ahead: number
  behind: number
  dirty: number
  diff: { files: number; insertions: number; deletions: number; top: DiffFile[] }
}

export type PlanTask = { id: string; title: string; status: 'todo' | 'doing' | 'done' | 'blocked'; gate?: 'human' }

export type SessionMessage = {
  id: string
  role: 'user' | 'operator' | 'tool' | 'guard'
  text: string
  at: string
  tool?: string
}

export type ReadyItem = { id: string; label: string; done: boolean; evidence?: string }

export type WorkDetail = Work & {
  worktrees: Worktree[]
  tasks: PlanTask[]
  session: { id: string; model: string; state: 'streaming' | 'idle' | 'waiting'; messages: SessionMessage[] }
  ready: ReadyItem[]
  runs: string[]
}
