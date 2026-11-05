// "Testar com este trabalho" (plano agentic-nxt-fluxo-do-trabalho): validar exige um teste
// da pessoa depois da última alteração. Teste = pelo menos um cenário do produto gerado no
// worktree do trabalho, disparado por uma pessoa (`by: 'human'`) e terminado; o que o
// assistente (token do operador) dispara não conta.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReadyItem } from './types.js'

export const TESTED_ID = 'tested'
export const TESTED_LABEL = 'Testado por você depois da última alteração'
export const NEED_TEST = 'falta testar com este trabalho depois da última alteração'

/** Tela Testar do produto já apontada para o trabalho (no ar × este trabalho). */
export const testLinkOf = (w: { id: string; product: string }) => `/products/${w.product}?tab=testar&work=${encodeURIComponent(w.id)}`

export interface TestState {
  /** Última alteração nos worktrees (commit ou arquivo não commitado). */
  lastChangeAt?: string
  /** Último teste da pessoa com este trabalho. */
  lastHumanTestAt?: string
}

/** Feito só com um teste da pessoa depois da última alteração (sem alteração, nada a testar). */
export const testedAfterChange = (t: TestState): boolean =>
  !!t.lastChangeAt && !!t.lastHumanTestAt && Date.parse(t.lastHumanTestAt) > Date.parse(t.lastChangeAt)

const fmt = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/** O item do "Pronto para validar", com quando foi a última alteração e o seu último teste. */
export function testedItem(t: TestState): ReadyItem {
  const done = testedAfterChange(t)
  const evidence = !t.lastChangeAt
    ? 'nenhuma alteração ainda'
    : !t.lastHumanTestAt
      ? `última alteração ${fmt(t.lastChangeAt)} · você ainda não testou com este trabalho`
      : done
        ? `última alteração ${fmt(t.lastChangeAt)} · seu último teste ${fmt(t.lastHumanTestAt)}`
        : `última alteração ${fmt(t.lastChangeAt)} · seu último teste (${fmt(t.lastHumanTestAt)}) é de antes dela`
  return { id: TESTED_ID, label: TESTED_LABEL, done, evidence }
}

/** O que conta como teste da pessoa num run gravado pelo Lab. */
type RunLike = { workId?: string; by?: string; status?: string; scenarioId?: string; source?: { kind?: string }; createdAt?: string }
export const isHumanTest = (r: RunLike, workId: string) =>
  r.workId === workId && r.by === 'human' && r.status === 'ok' && !!r.scenarioId && r.source?.kind === 'worktree' && !!r.createdAt

const cache = new Map<string, { version: number; value: Promise<Map<string, string>> }>()

/** Último teste da pessoa por trabalho, lido dos runs do Lab (`DATA_DIR/runs/*.json`). */
async function scan(dataDir: string): Promise<Map<string, string>> {
  const dir = join(dataDir, 'runs')
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json'))
  const runs = await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8').then((s) => JSON.parse(s) as RunLike, () => null)))
  const last = new Map<string, string>()
  for (const r of runs) {
    if (!r?.workId || !isHumanTest(r, r.workId)) continue
    const prev = last.get(r.workId)
    if (!prev || Date.parse(r.createdAt!) > Date.parse(prev)) last.set(r.workId, r.createdAt!)
  }
  return last
}

/**
 * `WorksDeps.humanTests` real. O Lab grava cada run com tmp + rename, o que muda o `mtime`
 * da pasta `runs/`: o scan só se repete quando ela mudou (a lista de trabalhos lê uma vez).
 */
export function humanTestsFrom(dataDir: string): (workId: string) => Promise<string | undefined> {
  return async (workId) => {
    const version = await stat(join(dataDir, 'runs')).then((s) => s.mtimeMs, () => 0)
    let hit = cache.get(dataDir)
    if (!hit || hit.version !== version) {
      hit = { version, value: scan(dataDir) }
      cache.set(dataDir, hit)
    }
    return (await hit.value).get(workId)
  }
}
