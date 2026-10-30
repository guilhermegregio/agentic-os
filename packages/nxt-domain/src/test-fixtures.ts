// Raízes das fixtures e cópia descartável para variar um repo (simular um trabalho).
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Roots } from './registry.js'

const FIX = fileURLToPath(new URL('./__fixtures__/', import.meta.url))
export const fixtureRoots: Roots = { app: join(FIX, 'app'), mastra: join(FIX, 'mastra'), agents: join(FIX, 'agents') }

/** Copia a fixture `repo` para um diretório temporário e aplica `edits` (arquivo → [de, para]). */
export async function variant(repo: keyof Roots, edits: Record<string, [string, string]>) {
  const dir = await mkdtemp(join(tmpdir(), `nxt-domain-${repo}-`))
  await cp(fixtureRoots[repo], dir, { recursive: true })
  for (const [rel, [from, to]] of Object.entries(edits)) {
    const p = join(dir, rel)
    const src = await readFile(p, 'utf8')
    if (!src.includes(from)) throw new Error(`variant: "${from}" não está em ${rel}`)
    await writeFile(p, src.replace(from, to))
  }
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) }
}
