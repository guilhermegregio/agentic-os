import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { WorkRecord } from './types.js'

/**
 * Trabalhos em `DATA_DIR/works.json`. Escrita atômica (tmp + rename) e serializada:
 * duas requisições ao mesmo tempo não perdem gravação.
 */
export class WorkStore {
  readonly file: string
  private chain: Promise<unknown> = Promise.resolve()
  private cache: WorkRecord[] | null = null

  constructor(dataDir: string) {
    this.file = join(dataDir, 'works.json')
  }

  async list(): Promise<WorkRecord[]> {
    if (this.cache) return this.cache
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as { works?: WorkRecord[] }
      this.cache = parsed.works ?? []
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.cache = []
    }
    return this.cache
  }

  /** Leitura síncrona do que já está em memória (o guard consulta a cada ferramenta). */
  peek(id: string): WorkRecord | undefined {
    return this.cache?.find((w) => w.id === id)
  }

  async get(id: string): Promise<WorkRecord | undefined> {
    return (await this.list()).find((w) => w.id === id)
  }

  /** Cria com o próximo id `w-NNN` (calculado dentro da fila: dois creates não colidem). */
  create(fn: (id: string) => WorkRecord): Promise<WorkRecord> {
    return this.enqueue(async (all) => {
      const n = Math.max(0, ...all.map((w) => Number(w.id.slice(2)) || 0)) + 1
      const next = { ...fn(`w-${String(n).padStart(3, '0')}`), updatedAt: new Date().toISOString() }
      return { all: [...all, next], result: next }
    })
  }

  /** Muda um trabalho dentro da fila de escrita; devolve o gravado. */
  update(id: string, fn: (w: WorkRecord) => WorkRecord): Promise<WorkRecord> {
    return this.enqueue(async (all) => {
      const i = all.findIndex((w) => w.id === id)
      if (i < 0) throw new Error(`trabalho não encontrado: ${id}`)
      const next = { ...fn(all[i]), updatedAt: new Date().toISOString() }
      return { all: all.map((w, k) => (k === i ? next : w)), result: next }
    })
  }

  private enqueue<T>(fn: (all: WorkRecord[]) => Promise<{ all: WorkRecord[]; result: T }>): Promise<T> {
    const run = this.chain.then(async () => {
      const { all, result } = await fn(await this.list())
      await this.write(all)
      return result
    })
    this.chain = run.catch(() => {})
    return run
  }

  private async write(all: WorkRecord[]) {
    await mkdir(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify({ works: all }, null, 2) + '\n', 'utf8')
    await rename(tmp, this.file)
    this.cache = all
  }
}
