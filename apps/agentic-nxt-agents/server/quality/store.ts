// Store da Qualidade em disco, fora dos repos (`DATA_DIR/quality/`): validação e
// feedback por run (`validations/<run>.json`, `feedback/<run>.json`), jobs dos botões
// (`jobs/<id>.json`), histórico dos evals rodados aqui (`history.json`) e o último
// verify por script e versão (`verify.json`). Escrita atômica (tmp + rename).
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { QualityJob, RunFeedback, RunValidation, SuitePoint, VerifyResult } from './types.js'

const ID_RE = /^[\w-]{1,80}$/

export async function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 1))
  await rename(tmp, file)
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return null
  }
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`

export type HistoryEntry = SuitePoint & { skill: string; source: 'main' | 'worktree'; workId?: string }

/** Chave do verify: o mesmo script na main e em cada trabalho tem resultado próprio. */
export const verifyKey = (script: string, workId?: string) => `${workId ?? 'main'}:${script}`

export class QualityStore {
  readonly root: string
  private dirs: Record<'validations' | 'feedback' | 'jobs', string>

  constructor(dataDir: string) {
    this.root = join(dataDir, 'quality')
    this.dirs = { validations: join(this.root, 'validations'), feedback: join(this.root, 'feedback'), jobs: join(this.root, 'jobs') }
    for (const d of Object.values(this.dirs)) mkdirSync(d, { recursive: true })
    mkdirSync(join(this.root, 'tmp'), { recursive: true })
  }

  private file(kind: keyof QualityStore['dirs'], id: string) {
    if (!ID_RE.test(id)) throw new Error(`id inválido: ${id}`)
    return join(this.dirs[kind], `${id}.json`)
  }

  getValidation = (runId: string) => (ID_RE.test(runId) ? readJson<RunValidation>(this.file('validations', runId)) : Promise.resolve(null))
  saveValidation = (v: RunValidation) => writeJson(this.file('validations', v.runId), v)

  getFeedback = (runId: string) => (ID_RE.test(runId) ? readJson<RunFeedback>(this.file('feedback', runId)) : Promise.resolve(null))
  saveFeedback = (f: RunFeedback) => writeJson(this.file('feedback', f.runId), f)

  getJob = (id: string) => (ID_RE.test(id) ? readJson<QualityJob>(this.file('jobs', id)) : Promise.resolve(null))
  saveJob = (j: QualityJob) => writeJson(this.file('jobs', j.id), j)

  async listJobs(): Promise<QualityJob[]> {
    const files = (await readdir(this.dirs.jobs).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
    const all = await Promise.all(files.map((f) => readJson<QualityJob>(join(this.dirs.jobs, f))))
    return all.filter((j): j is QualityJob => !!j?.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  async history(): Promise<HistoryEntry[]> {
    return (await readJson<HistoryEntry[]>(join(this.root, 'history.json'))) ?? []
  }

  /** Ler-mudar-gravar dos arquivos compartilhados um de cada vez. */
  private chain: Promise<unknown> = Promise.resolve()
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn)
    this.chain = p.catch(() => {})
    return p
  }

  addHistory(e: HistoryEntry) {
    return this.locked(async () => {
      const all = await this.history()
      await writeJson(join(this.root, 'history.json'), [...all, e].slice(-500))
    })
  }

  async verifyResults(): Promise<Record<string, VerifyResult>> {
    return (await readJson<Record<string, VerifyResult>>(join(this.root, 'verify.json'))) ?? {}
  }

  saveVerify(key: string, v: VerifyResult) {
    return this.locked(async () => {
      const all = await this.verifyResults()
      await writeJson(join(this.root, 'verify.json'), { ...all, [key]: v })
    })
  }
}
