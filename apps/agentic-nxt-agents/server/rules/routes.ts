// Feature Regras: as regras de cada gerador contra as cópias, com selo por regra, e o
// catálogo de exercícios (autocomplete). `root=main` lê só as mains — o que está no ar;
// o worktree de um trabalho só aparece com `root=<workId>`.
//
//   GET  /api/products/:id/rules?generator=<id>&root=main|<workId>   → RulesView
//   GET  /api/catalog/exercises                                       → CatalogExercise[]
//
// Mudar regras = abrir trabalho. As rotas de escrita NUNCA gravam nos repos: validam o
// pedido contra a main e criam um trabalho `regras` pela feature Trabalhos (HTTP em
// processo); quem edita é o operador, no worktree.
//
//   POST /api/products/:id/rules/preview      { generator, changes }        → ChangeSetPreview (não grava nada)
//   POST /api/products/:id/rules/works        { generator, changes, text }  → { workId } (400 se algo foi recusado)
//   POST /api/products/:id/rules/consolidate  { generator }                 → { workId } (about consolidar:<gerador>)
//   POST /api/products/:id/rules/align        { generator, rule }           → { workId } (about alinhar:<gerador>:<regra>)
//   GET  /api/works/:id/rules-diff                                          → RulesDiff (main × worktree, regra a regra)
//
// Cache por (raiz, mtime dos arquivos lidos): a aba abre rápido e uma mudança nos repos
// aparece na próxima leitura.
import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context, Hono } from 'hono'
import {
  GENERATORS,
  ProductRulesSchema,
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
import { copyChecklist, describeChange, divergencesOf, diffRules, findRule, previewChangeSet, sealLines, shortLabel } from './changes.js'
import type { CatalogExercise, GeneratorRef, GeneratorRules, RulesDiff, RulesView, RulesWorkMode, RuleChange } from './types.js'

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
  const catalogList = async () => {
    const sig = await signature([join(ctx.roots.mastra, VIDEO_CATALOG), join(ctx.roots.mastra, VIDEO_CSV)])
    if (!catalog || catalog.sig !== sig) {
      const value = readVideoCatalog(ctx.roots.mastra).then((list) => list && list.map(({ name, slug, group, video }) => ({ name, slug, ...(group ? { group } : {}), video })))
      catalog = { sig, value }
    }
    return catalog.value
  }
  app.get('/api/catalog/exercises', need('ver'), async (c) => {
    const list = await catalogList()
    return list ? c.json(list) : c.json({ error: `catálogo de vídeos não encontrado em ${VIDEO_CATALOG}` }, 404)
  })

  // --- mudar regras = abrir trabalho ------------------------------------------------

  /** Produto e gerador do pedido; erro em pt-BR quando não batem. */
  const target = async (c: Context): Promise<{ product: ProductId; generator: string; body: Record<string, unknown> } | Response> => {
    const product = c.req.param('id') as ProductId
    if (!PRODUCT_IDS.includes(product)) return c.json({ error: `produto desconhecido: ${product}` }, 404)
    const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const generator = typeof body.generator === 'string' ? body.generator : ''
    const gens = GENERATORS.filter((g) => g.product === product)
    if (!gens.some((g) => g.id === generator)) return c.json({ error: `escolha um gerador de ${product} (${gens.map((g) => g.id).join(', ')})` }, 400)
    return { product, generator, body }
  }

  /** Regra do gerador na MAIN (o que está no ar): é contra ela que a mudança é validada. */
  const mainRules = async (generator: string) => {
    const e = await entryFor('main', ctx.roots)
    return { e, resolved: await e.reader.resolve(generator) }
  }

  /** Cria o trabalho pela feature Trabalhos (HTTP em processo, como o Sync). */
  const createWork = async (c: Context, body: Record<string, unknown>) => {
    const token = ctx.cfg?.token
    const res = await app.request('/api/works', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-nxtag-token': token } : {}) },
      body: JSON.stringify(body),
    })
    const out = (await res.json().catch(() => null)) as { id?: string; workId?: string; error?: string } | null
    const workId = out?.workId ?? out?.id
    if (!res.ok || !workId) return c.json({ error: `não deu para abrir o trabalho: ${out?.error ?? res.status}` }, res.ok ? 502 : (res.status as 400))
    return c.json({ workId })
  }

  const failed = (c: Context, err: unknown) => c.json({ error: `não deu para ler as regras: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}` }, 502)

  /** Repos que o trabalho toca (sugestão ao operador): os do checklist, menos o vault. */
  const reposOf = (items: { repo: string; afterMerge?: boolean }[]) => [...new Set(items.filter((i) => !i.afterMerge && i.repo !== 'vault-nxt').map((i) => i.repo))]

  app.post('/api/products/:id/rules/preview', need('regras:editar'), async (c) => {
    const t = await target(c)
    if (t instanceof Response) return t
    try {
      const { resolved } = await mainRules(t.generator)
      const { changes: _c, ...preview } = previewChangeSet(resolved.rules, await catalogList(), t.body.changes, resolved.origin === 'fonte-unica')
      return c.json(preview)
    } catch (err) {
      return failed(c, err)
    }
  })

  app.post('/api/products/:id/rules/works', need('regras:editar'), need('trabalhos:criar'), async (c) => {
    const t = await target(c)
    if (t instanceof Response) return t
    let preview: ReturnType<typeof previewChangeSet>
    let hasSource: boolean
    try {
      const { resolved } = await mainRules(t.generator)
      hasSource = resolved.origin === 'fonte-unica'
      preview = previewChangeSet(resolved.rules, await catalogList(), t.body.changes, hasSource)
    } catch (err) {
      return failed(c, err)
    }
    if (preview.rejected.length) return c.json({ error: `mudança recusada: ${preview.rejected.map((r) => r.reason).join('; ')}`, rejected: preview.rejected }, 400)
    if (!preview.changes.length) return c.json({ error: 'a mudança está vazia' }, 400)
    const g = GENERATORS.find((x) => x.id === t.generator)!
    const why = typeof t.body.text === 'string' && t.body.text.trim() ? t.body.text.trim() : ''
    const changes: RuleChange[] = preview.changes
    const text = [why || '(sem motivo informado)', `Mudança em ${g.label}:\n${changes.map((x) => `- ${describeChange(x)}`).join('\n')}`].join('\n\n')
    return createWork(c, {
      product: t.product,
      kind: 'regras',
      title: `Regras ${shortLabel(t.generator)}: ${changes.length === 1 ? describeChange(changes[0]) : `${changes.length} mudanças`}`,
      about: `mudar:${t.generator}`,
      text,
      repos: reposOf(copyChecklist(t.generator, { mode: 'mudar', changes, hasSource })),
      rules: { generator: t.generator, changes, mode: 'mudar' satisfies RulesWorkMode, hasSource },
    })
  })

  app.post('/api/products/:id/rules/consolidate', need('regras:editar'), need('trabalhos:criar'), async (c) => {
    const t = await target(c)
    if (t instanceof Response) return t
    const g = GENERATORS.find((x) => x.id === t.generator)!
    let draftJson: unknown
    let divergences: string[]
    try {
      const { e, resolved } = await mainRules(t.generator)
      if (resolved.origin === 'fonte-unica') return c.json({ error: `${g.label} já tem fonte única (${sourcePath(t.generator)})` }, 409)
      // rascunho do rules.json a partir do script, validado pelo zod
      const draft = { ...(await e.reader.script(t.generator)), origin: 'fonte-unica' }
      const v = ProductRulesSchema.safeParse(draft)
      if (!v.success) return c.json({ error: `o rascunho gerado do script não passa no zod: ${v.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` }, 502)
      draftJson = v.data
      divergences = divergencesOf(await generatorRules(e, t.generator))
    } catch (err) {
      return failed(c, err)
    }
    return createWork(c, {
      product: t.product,
      kind: 'regras',
      title: `Consolidar regras: ${shortLabel(t.generator)}`,
      about: `consolidar:${t.generator}`,
      text: `Consolidar as regras de ${g.label}: criar a fonte única a partir do script, listando cada divergência entre as cópias (${divergences.length}) para eu decidir qual valor vale.`,
      repos: reposOf(copyChecklist(t.generator, { mode: 'consolidar', hasSource: false })),
      rules: { generator: t.generator, changes: [], mode: 'consolidar' satisfies RulesWorkMode, hasSource: false, divergences, draftJson },
    })
  })

  app.post('/api/products/:id/rules/align', need('regras:editar'), need('trabalhos:criar'), async (c) => {
    const t = await target(c)
    if (t instanceof Response) return t
    const rule = typeof t.body.rule === 'string' ? t.body.rule.trim() : ''
    if (!rule) return c.json({ error: 'diga qual regra alinhar' }, 400)
    const g = GENERATORS.find((x) => x.id === t.generator)!
    let view: GeneratorRules
    try {
      const { e } = await mainRules(t.generator)
      view = await generatorRules(e, t.generator)
    } catch (err) {
      return failed(c, err)
    }
    const row = findRule(view, rule)
    if (!row) return c.json({ error: `regra não encontrada em ${g.label}: ${rule}` }, 404)
    const copies = [...sealLines(row.seals), ...(row.extraIn ?? []).map((x) => `${x}: só existe nesta cópia`)]
    if (!copies.length) return c.json({ error: `“${rule}” não tem cópia divergente em ${g.label}` }, 409)
    const hasSource = view.origin === 'fonte-unica'
    return createWork(c, {
      product: t.product,
      kind: 'regras',
      title: `Alinhar ${shortLabel(t.generator)}: ${rule}`,
      about: `alinhar:${t.generator}:${rule}`,
      text: `No ${g.label}, alinhar as cópias de “${rule}” com ${hasSource ? 'a fonte única' : 'o script'} (${row.value}).`,
      repos: [...new Set(copies.map((x) => /— (\w+(?:-\w+)?):/.exec(x)?.[1]).filter((x): x is string => !!x && x !== 'vault-nxt'))],
      rules: { generator: t.generator, changes: [], mode: 'alinhar' satisfies RulesWorkMode, hasSource, rule: { name: row.rule, section: row.section, value: row.value, copies } },
    })
  })

  // diferença no ar × trabalho, regra a regra, por gerador tocado (só leitura)
  app.get('/api/works/:id/rules-diff', need('ver'), async (c) => {
    const id = c.req.param('id')
    const w = (await works.get(id)) as (Awaited<ReturnType<typeof works.get>> & { rules?: { generator: string } }) | null
    if (!w) return c.json({ error: `trabalho ${id} não encontrado` }, 404)
    if (!w.rules) return c.json({ error: `${id} não é um trabalho de regras` }, 400)
    const roots = await works.roots(w)
    const out: RulesDiff = { workId: id, generators: [] }
    for (const gen of [w.rules.generator]) {
      const g = GENERATORS.find((x) => x.id === gen)
      if (!g) continue
      try {
        const [main, work] = await Promise.all([entryFor('main', ctx.roots).then((e) => generatorRules(e, gen)), entryFor(id, roots).then((e) => generatorRules(e, gen))])
        out.generators.push({ generator: gen, label: g.label, origin: { main: main.origin, work: work.origin }, rows: diffRules(main, work) })
      } catch (err) {
        out.generators.push({ generator: gen, label: g.label, origin: { main: 'script', work: 'script' }, rows: [], error: err instanceof Error ? err.message.split('\n')[0] : String(err) })
      }
    }
    return c.json(out)
  })
}
