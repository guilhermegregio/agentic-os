// "Abrir trabalho de sync" a partir de uma checagem vermelha: título e contexto saem do
// check; os repos afetados, do tipo de check mais os repos citados nos detalhes. O
// vínculo check → trabalho fica em `DATA_DIR/sync/works.json` para mostrar o link em
// vez de criar outro.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PRODUCTS, REPO_KEYS, REPO_NAMES, type DriftCheck, type DriftCheckId, type RepoKey } from '@agentic-os/nxt-domain'
import type { CreateWork, WorkRef } from './works.js'
import { isOpen } from './works.js'

/** Onde cada checagem olha (os detalhes podem acrescentar repos citados). */
const CHECK_REPOS: Record<DriftCheckId, RepoKey[]> = {
  'anamnese-vocab': ['app', 'mastra'],
  'preferences-vocab': ['app'],
  'skill-bundle': ['agents', 'mastra'],
  'skill-vs-script': ['agents', 'mastra'],
  'output-schema': ['mastra', 'app'],
  'verify-paths': ['mastra'],
  'rules-parity': ['agents', 'mastra', 'app'],
  'cycle-weeks': ['mastra', 'app'],
}

export function affectedRepos(check: Pick<DriftCheck, 'id' | 'summary' | 'details'>): RepoKey[] {
  const text = [check.summary, ...check.details].join('\n')
  const mentioned = REPO_KEYS.filter((k) => text.includes(REPO_NAMES[k]))
  return REPO_KEYS.filter((k) => CHECK_REPOS[check.id].includes(k) || mentioned.includes(k))
}

export const aboutOf = (id: DriftCheckId) => `sync:${id}`

export function syncWorkDraft(check: DriftCheck): CreateWork {
  const repos = affectedRepos(check)
  const product = check.product ? PRODUCTS[check.product].name : null
  const context = [
    `Checagem técnica "${check.title}" (${check.id}) com problema${product ? ` em ${product}` : ''}.`,
    `Resumo: ${check.summary}`,
    ...(check.details.length ? ['Detalhes:', ...check.details.map((d) => `- ${d}`)] : []),
    `Repos afetados: ${repos.map((k) => REPO_NAMES[k]).join(', ')}.`,
    `Rodada em ${check.checkedAt}. Corrigir nos worktrees do trabalho até a checagem ficar ok; nada de deploy.`,
  ].join('\n')
  return {
    title: `Sync: ${check.title}`,
    kind: 'sync',
    repos,
    context,
    ...(check.product ? { product: check.product } : {}),
    about: aboutOf(check.id),
    text: context,
  }
}

type Links = Partial<Record<DriftCheckId, string>>

export function linkStore(dataDir: string) {
  const file = join(dataDir, 'sync', 'works.json')
  const load = async (): Promise<Links> => JSON.parse(await readFile(file, 'utf8').catch(() => '{}')) as Links
  return {
    load,
    async set(id: DriftCheckId, workId: string) {
      const links = await load()
      links[id] = workId
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, JSON.stringify(links, null, 2))
    },
  }
}

/** Trabalho em aberto para a checagem: o vinculado aqui, senão um de sync com o mesmo `about`. */
export function openWorkFor(id: DriftCheckId, links: Links, works: WorkRef[]): string | undefined {
  const open = works.filter(isOpen)
  const linked = links[id]
  if (linked && open.some((w) => w.id === linked)) return linked
  return open.find((w) => w.about === aboutOf(id))?.id
}
