// Store do Lab em disco, fora dos repos: `DATA_DIR/runs/<id>.json` (um arquivo por
// run), `DATA_DIR/lab/compares/<id>.json` (pares no ar × trabalho),
// `DATA_DIR/cycles/<id>.json` (ciclo completo: semana → run, mesma seed) e
// `DATA_DIR/lab/presets.json` (respostas salvas). Escrita atômica (tmp + rename).
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CompareRecord, CycleRecord, RunRecord, RunSummary } from './types.js'

const ID_RE = /^[\w-]{1,80}$/

async function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 1))
  await rename(tmp, file)
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return null
  }
}

/** Id ordenável por tempo: `run-<base36 ms>-<4 hex>`. */
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`

/** Título do histórico: o que gerou e o que saiu (ou o erro). */
export function titleOf(r: RunRecord): string {
  if (r.status === 'failed') return r.error ?? 'falhou'
  if (r.status === 'running') return 'gerando…'
  const h1 = /^#\s+(.+)$/m.exec(r.markdown)?.[1]?.trim()
  return h1 ?? `${r.target.id} · S${r.input.semana}`
}

export function summarize(r: RunRecord): RunSummary {
  const { markdown: _m, json: _j, ...rest } = r
  return { ...rest, title: titleOf(r) }
}

export class LabStore {
  readonly runsDir: string
  readonly comparesDir: string
  readonly presetsFile: string
  readonly cyclesDir: string

  constructor(dataDir: string) {
    this.runsDir = join(dataDir, 'runs')
    this.comparesDir = join(dataDir, 'lab', 'compares')
    this.presetsFile = join(dataDir, 'lab', 'presets.json')
    this.cyclesDir = join(dataDir, 'cycles')
    mkdirSync(this.runsDir, { recursive: true })
    mkdirSync(this.comparesDir, { recursive: true })
    mkdirSync(this.cyclesDir, { recursive: true })
  }

  saveCycle(c: CycleRecord) {
    return writeJson(join(this.cyclesDir, `${c.id}.json`), c)
  }

  getCycle(id: string): Promise<CycleRecord | null> {
    return ID_RE.test(id) ? readJson<CycleRecord>(join(this.cyclesDir, `${id}.json`)) : Promise.resolve(null)
  }

  /** Ciclos do mais novo para o mais antigo. */
  async listCycles(): Promise<CycleRecord[]> {
    const files = (await readdir(this.cyclesDir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
    const all = await Promise.all(files.map((f) => readJson<CycleRecord>(join(this.cyclesDir, f))))
    return all.filter((c): c is CycleRecord => !!c?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  }

  saveRun(r: RunRecord) {
    return writeJson(join(this.runsDir, `${r.id}.json`), r)
  }

  getRun(id: string): Promise<RunRecord | null> {
    return ID_RE.test(id) ? readJson<RunRecord>(join(this.runsDir, `${id}.json`)) : Promise.resolve(null)
  }

  /** Runs do mais novo para o mais antigo. */
  async listRuns(): Promise<RunRecord[]> {
    const files = (await readdir(this.runsDir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
    const runs = await Promise.all(files.map((f) => readJson<RunRecord>(join(this.runsDir, f))))
    return runs.filter((r): r is RunRecord => !!r?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  }

  saveCompare(c: CompareRecord) {
    return writeJson(join(this.comparesDir, `${c.id}.json`), c)
  }

  getCompare(id: string): Promise<CompareRecord | null> {
    return ID_RE.test(id) ? readJson<CompareRecord>(join(this.comparesDir, `${id}.json`)) : Promise.resolve(null)
  }

  async listCompares(): Promise<CompareRecord[]> {
    const files = (await readdir(this.comparesDir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
    const all = await Promise.all(files.map((f) => readJson<CompareRecord>(join(this.comparesDir, f))))
    return all.filter((c): c is CompareRecord => !!c?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async readPresets<T>(): Promise<T[]> {
    return (await readJson<T[]>(this.presetsFile)) ?? []
  }

  writePresets<T>(presets: T[]) {
    return writeJson(this.presetsFile, presets)
  }
}

/** Fila com limite de concorrência: no máximo `limit` tarefas rodando ao mesmo tempo. */
export class Queue {
  private running = 0
  private waiting: (() => void)[] = []

  constructor(readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    // o slot de quem termina passa direto para o próximo da fila (sem janela para furar)
    if (this.running >= this.limit) await new Promise<void>((r) => this.waiting.push(r))
    else this.running++
    try {
      return await task()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  get stats() {
    return { running: this.running, waiting: this.waiting.length, limit: this.limit }
  }
}
