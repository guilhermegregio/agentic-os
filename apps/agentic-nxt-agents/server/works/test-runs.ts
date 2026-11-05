// Só para os testes: grava um run do Lab como a tela Testar grava (cenário do produto no
// worktree do trabalho, no ar × trabalho), com quem disparou e quando.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

let n = 0

export function saveTestRun(dataDir: string, workId: string, o: { by?: 'human' | 'operator'; at?: string; status?: 'ok' | 'failed' | 'running'; scenarioId?: string } = {}): string {
  const id = `run-test-${Date.now().toString(36)}-${n++}`
  mkdirSync(join(dataDir, 'runs'), { recursive: true })
  const record = {
    id,
    status: o.status ?? 'ok',
    target: { kind: 'script', id: 'nxt-lift-advanced-script' },
    source: { kind: 'worktree', workId },
    input: { product: 'weight-training', anamnese: {}, semana: 1, seed: 1 },
    markdown: '# treino',
    json: null,
    seed: 1,
    durationMs: 1,
    shas: {},
    workId,
    ...(o.by ? { by: o.by } : {}),
    product: 'weight-training',
    ...(o.scenarioId !== '' ? { scenarioId: o.scenarioId ?? 'avancado-lesao-ombro' } : {}),
    compareId: 'cmp-test',
    pairId: 'pair-test',
    createdAt: o.at ?? new Date().toISOString(),
  }
  writeFileSync(join(dataDir, 'runs', `${id}.json`), JSON.stringify(record))
  return id
}
