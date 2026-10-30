// Presets de respostas: o exemplo versionado do Mastra (`nxtapp-vps/specs/anamnese.json`,
// musculação) e os salvos pelo Lab em `DATA_DIR/lab/presets.json`.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProductId, Roots } from '@agentic-os/nxt-domain'
import type { LabStore } from './store.js'
import { newId } from './store.js'
import { LabError, type AnamneseAnswers, type Scenario } from './types.js'

export type Preset = Scenario & { product: ProductId; source: 'spec' | 'saved'; createdAt?: string }

/**
 * `specs/anamnese.json` descreve cada campo com os valores aceitos (`"a|b|c"`, às vezes
 * com comentário entre parênteses). Vira um preset concreto com o primeiro valor.
 */
export function specToAnswers(spec: Record<string, unknown>): AnamneseAnswers {
  const out: AnamneseAnswers = {}
  for (const [k, v] of Object.entries(spec)) {
    if (typeof v === 'string') out[k] = v.split(/\s*\(/)[0].split('|')[0].trim()
    else if (typeof v === 'number') out[k] = String(v)
    else if (typeof v === 'boolean') out[k] = v
    else if (Array.isArray(v)) out[k] = v.map(String)
  }
  return out
}

export async function specPreset(mastraRoot: string): Promise<Preset | null> {
  try {
    const spec = JSON.parse(await readFile(join(mastraRoot, 'specs', 'anamnese.json'), 'utf8')) as Record<string, unknown>
    return { id: 'spec-anamnese', label: 'specs/anamnese.json (exemplo do Mastra)', product: 'weight-training', answers: specToAnswers(spec), flags: {}, source: 'spec' }
  } catch {
    return null
  }
}

export async function listPresets(store: LabStore, roots: Roots, product?: ProductId): Promise<Preset[]> {
  const spec = await specPreset(roots.mastra)
  const saved = await store.readPresets<Preset>()
  return [...(spec ? [spec] : []), ...saved].filter((p) => !product || p.product === product)
}

export async function savePreset(store: LabStore, body: Partial<Preset>): Promise<Preset> {
  if (!body.product || !body.label?.trim() || !body.answers || typeof body.answers !== 'object') throw new LabError('preset precisa de product, label e answers', 400)
  const preset: Preset = {
    id: newId('preset'),
    label: body.label.trim(),
    product: body.product,
    answers: body.answers,
    flags: body.flags ?? {},
    source: 'saved',
    createdAt: new Date().toISOString(),
  }
  const all = await store.readPresets<Preset>()
  await store.writePresets([...all, preset])
  return preset
}

export async function deletePreset(store: LabStore, id: string): Promise<void> {
  const all = await store.readPresets<Preset>()
  if (!all.some((p) => p.id === id)) throw new LabError(`preset ${id} não encontrado`, 404)
  await store.writePresets(all.filter((p) => p.id !== id))
}
