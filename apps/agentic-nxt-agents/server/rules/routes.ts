// Feature Regras (só leitura): as regras de cada gerador contra as cópias, com selo por
// regra, e o catálogo de exercícios (autocomplete). `root=main` lê só as mains — o que
// está no ar; o worktree de um trabalho só aparece com `root=<workId>`.
//
//   GET /api/products/:id/rules?generator=<id>&root=main|<workId>   → RulesView
//   GET /api/catalog/exercises                                       → CatalogExercise[]
//
// Cache por (raiz, mtime dos arquivos lidos): a aba abre rápido e uma mudança nos repos
// aparece na próxima leitura.
import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Hono } from 'hono'
import {
  GENERATORS,
  PRODUCT_IDS,
  VIDEO_CATALOG,
  VIDEO_CSV,
  VALIDATOR_PROMPT,
  copiesOf,
  defaultVaultNxt,
  originNotice,
  readVideoCatalog,
  rulesParity,
  rulesReader,
  sourcePath,
  type ProductId,
  type Roots,
  type RulesReader,
} from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { ttlCache } from '../sync/cache.js'
import { worksClient } from '../sync/works.js'
import { need } from '../access/access.js'
import type { CatalogExercise, GeneratorRef, GeneratorRules, RulesView } from './types.js'

/** Arquivos que as regras de todos os geradores leem (o mapa de cópias + pastas da skill e do script). */
async function watchedFiles(roots: Roots, vault: string | null): Promise<string[]> {
  const repoRoot: Record<string, string | null> = { app: roots.app, mastra: roots.mastra, agents: roots.agents, 'vault-nxt': vault }
  const files = new Set<string>()
  const dirs = new Set<string>()
  for (const g of GENERATORS) {
    for (const c of copiesOf(g.id)) if (repoRoot[c.repo]) files.add(join(repoRoot[c.repo]!, c.path))
    files.add(join(roots.agents, sourcePath(g.id)))
    if (g.skill) dirs.add(join(roots.agents, 'skills', g.skill, 'references'))
    dirs.add(join(roots.mastra, 'packages', g.script, 'src'))
    dirs.add(join(roots.mastra, 'packages', g.script, 'src', 'data'))
  }
  files.add(join(roots.mastra, VIDEO_CATALOG)).add(join(roots.mastra, VIDEO_CSV))
  if (vault) files.add(join(vault, VALIDATOR_PROMPT))
  for (const d of dirs) for (const f of await readdir(d).catch(() => [] as string[])) files.add(join(d, f))
  return [...files].sort()
}

/** Impressão digital (caminho, mtime, tamanho) dos arquivos lidos; ausente entra como "-". */
async function signature(files: string[]): Promise<string> {
  const h = createHash('sha1')
  const stats = await Promise.all(files.map((f) => stat(f).catch(() => null)))
  files.forEach((f, i) => h.update(`${f}:${stats[i] ? `${stats[i]!.mtimeMs}:${stats[i]!.size}` : '-'}\n`))
  return h.digest('hex')
}

export function register(app: Hono, ctx: AppContext) {
  const works = worksClient(app, ctx, ttlCache(10_000))
  const vault = defaultVaultNxt(ctx.roots)

  /** Um leitor por raiz, trocado quando algum arquivo lido muda. */
  const readers = new Map<string, { sig: string; reader: RulesReader; views: Map<string, Promise<GeneratorRules>> }>()
  const entryFor = async (root: string, roots: Roots) => {
    const sig = await signature(await watchedFiles(roots, vault))
    let e = readers.get(root)
    if (!e || e.sig !== sig) {
      e = { sig, reader: rulesReader(roots, { vaultNxt: vault }), views: new Map() }
      readers.set(root, e)
    }
    return e
  }

  const rootsOf = async (root: string): Promise<Roots | null> => {
    if (root === 'main') return ctx.roots
    const w = await works.get(root)
    return w ? works.roots(w) : null
  }

  const generatorRules = (e: { reader: RulesReader; views: Map<string, Promise<GeneratorRules>> }, id: string): Promise<GeneratorRules> => {
    let v = e.views.get(id)
    if (!v) {
      const g = GENERATORS.find((x) => x.id === id)!
      v = (async () => {
        const [ref, p] = await Promise.all([e.reader.resolve(id), rulesParity(e.reader, id)])
        const { generatorId: _, ...rest } = p
        return { id, label: g.label, kind: g.kind, notice: originNotice(ref, id), ...rest }
      })()
      v.catch(() => e.views.get(id) === v && e.views.delete(id))
      e.views.set(id, v)
    }
    return v
  }

  app.get('/api/products/:id/rules', need('ver'), async (c) => {
    const product = c.req.param('id') as ProductId
    if (!PRODUCT_IDS.includes(product)) return c.json({ error: `produto desconhecido: ${product}` }, 404)
    const gens = GENERATORS.filter((g) => g.product === product)
    if (!gens.length) return c.json({ error: `${product} não tem gerador` }, 404)
    const wanted = c.req.query('generator') || gens[0].id
    if (!gens.some((g) => g.id === wanted)) return c.json({ error: `gerador ${wanted} não é de ${product} (geradores: ${gens.map((g) => g.id).join(', ')})` }, 400)
    const root = c.req.query('root') || 'main'
    const roots = await rootsOf(root)
    if (!roots) return c.json({ error: `trabalho ${root} não encontrado` }, 404)
    try {
      const e = await entryFor(root, roots)
      const [generator, generators] = await Promise.all([
        generatorRules(e, wanted),
        Promise.all(
          gens.map(async (g): Promise<GeneratorRef> => {
            const r = await e.reader.resolve(g.id)
            return { id: g.id, label: g.label, kind: g.kind, origin: r.origin, weeks: r.rules.constraints.weeks ?? null }
          }),
        ),
      ])
      const view: RulesView = { product, root, generators, generator }
      return c.json(view)
    } catch (err) {
      return c.json({ error: `não deu para ler as regras: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}` }, 502)
    }
  })

  // catálogo de vídeos da main (o que está no ar), com cache pelo mtime do arquivo
  let catalog: { sig: string; value: Promise<CatalogExercise[] | null> } | null = null
  app.get('/api/catalog/exercises', need('ver'), async (c) => {
    const sig = await signature([join(ctx.roots.mastra, VIDEO_CATALOG), join(ctx.roots.mastra, VIDEO_CSV)])
    if (!catalog || catalog.sig !== sig) {
      const value = readVideoCatalog(ctx.roots.mastra).then((list) => list && list.map(({ name, slug, group, video }) => ({ name, slug, ...(group ? { group } : {}), video })))
      catalog = { sig, value }
    }
    const list = await catalog.value
    return list ? c.json(list) : c.json({ error: `catálogo de vídeos não encontrado em ${VIDEO_CATALOG}` }, 404)
  })
}
