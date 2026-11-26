// Produto novo: nasce de um prompt, de anexos ou dos dois.
//
// 1. rascunho (`POST /api/products/drafts`): um `WorkRecord` com `draft: true`, sem
//    worktree e fora das listas (Trabalhos e Início). Os anexos já vão para
//    `DATA_DIR/works/<id>/attachments/`. O operador do rascunho roda na pasta do trabalho;
// 2. o operador mostra o que reconheceu e o que não reconheceu por anexo (`recognized`) e
//    monta as regras propostas (`rules`): lacuna fica de fora, com a pergunta;
// 3. a pessoa revisa, pede correções ou aceita (`accept`, com nome, slug, modalidade e
//    família base): o rascunho vira o trabalho `novo-produto`, com worktrees nos 3
//    repos e a fonte única `skills/<slug>/rules.json` no worktree desde o início. O
//    operador segue o playbook (spec e protótipo primeiro, como validação humana).
//
// Nada disso escreve na main: a fonte única vai para o worktree; o resto, para a pasta do
// trabalho.
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  ConstraintsSchema,
  PeriodWeekSchema,
  PhaseSchema,
  PRODUCT_IDS,
  ProductRulesSchema,
  RuleExerciseSchema,
  SplitSchema,
  defaultVaultNxt,
  type ProductId,
  type RepoKey,
} from '@agentic-os/nxt-domain'
import { attachmentsBlock, slugOfName, type WorkAttachment } from '../attachments/store.js'
import { messagesFromEvents, startOperator, workHome } from '../operator/session.js'
import { inferProduct, titleOf } from './infer.js'
import { WorkError, type WorksService } from './service.js'
import { BASE_FAMILIES, type BaseFamily, type DraftView, type NewProduct, type ProductRulesDraft, type RulesGap, type WorkRecord } from './types.js'

export const PLAYBOOK_REL = '10-projects/nxt-app-workout/guides/novo-produto-playbook.md'
/** Repos do trabalho `novo-produto`: agents primeiro (é onde mora a fonte única e roda o operador). */
export const NEW_PRODUCT_REPOS: RepoKey[] = ['agents', 'mastra', 'app']

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Produto existente da família base (as telas que pedem um produto mostram este). */
const FAMILY_PRODUCT: Record<BaseFamily, ProductId | null> = { 'nxt-lift': 'weight-training', 'nxt-strength-runners': 'strength-runners', 'nxt-run': 'running', nenhuma: null }

export type DraftInput = { text?: unknown; name?: unknown; slug?: unknown; modality?: unknown; baseFamily?: unknown; attachments?: unknown }
type Info = Pick<NewProduct, 'name' | 'slug' | 'modality' | 'baseFamily'>

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** Nome, slug, modalidade e família base do corpo (o que vier); inválido → 400. */
function infoOf(input: DraftInput): Info {
  const out: Info = {}
  const name = str(input.name, 80)
  const slug = str(input.slug, 60)
  const modality = str(input.modality, 60)
  const family = str(input.baseFamily, 40)
  if (name) out.name = name
  if (slug) {
    if (!SLUG_RE.test(slug)) throw new WorkError(400, `slug inválido: “${slug}” (só letras minúsculas, números e hífen, ex.: kettlebell-home)`)
    out.slug = slug
  }
  if (modality) out.modality = modality
  if (family) {
    if (!(BASE_FAMILIES as readonly string[]).includes(family)) throw new WorkError(400, `família base desconhecida: ${family} (use ${BASE_FAMILIES.join(', ')})`)
    out.baseFamily = family as BaseFamily
  }
  return out
}

// --- regras propostas: o ProductRules com tudo opcional, validado pelo zod por seção --

const SECTION_SCHEMAS = {
  exercises: RuleExerciseSchema.partial({ id: true }).array(),
  splits: SplitSchema.partial({ id: true }).array(),
  phases: PhaseSchema.array(),
  periodization: PeriodWeekSchema.array(),
  constraints: ConstraintsSchema,
} as const
const SECTIONS = ['tiers', 'exercises', 'splits', 'phases', 'periodization', 'constraints', 'injuryRules'] as const

const isStrOpt = (v: unknown) => v === undefined || typeof v === 'string'

/** Valida as regras propostas; devolve os erros em pt-BR (vazio = ok). */
export function checkDraftRules(rules: unknown, gaps: unknown): string[] {
  const errors: string[] = []
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return ['rules deve ser um objeto (ProductRules com campos opcionais)']
  const r = rules as Record<string, unknown>
  for (const k of Object.keys(r)) if (!(SECTIONS as readonly string[]).includes(k)) errors.push(`campo desconhecido em rules: ${k} (use ${SECTIONS.join(', ')})`)
  if (r.tiers !== undefined) {
    const ok = Array.isArray(r.tiers) && r.tiers.every((t) => t && typeof t === 'object' && typeof (t as { tier?: unknown }).tier === 'string' && (t as { tier: string }).tier.trim() && ['label', 'role', 'reps', 'rest', 'cadence'].every((f) => isStrOpt((t as Record<string, unknown>)[f])))
    if (!ok) errors.push('tiers: lista de { tier, label?, role?, reps?, rest?, cadence? } (textos)')
  }
  for (const [k, schema] of Object.entries(SECTION_SCHEMAS)) {
    if (r[k] === undefined) continue
    const v = schema.safeParse(r[k])
    if (!v.success) errors.push(...v.error.issues.slice(0, 3).map((i) => `${k}${i.path.length ? `.${i.path.join('.')}` : ''}: ${i.message}`))
  }
  if (r.injuryRules !== undefined && !(Array.isArray(r.injuryRules) && r.injuryRules.every((x) => x && typeof x === 'object' && ['region', 'category', 'text'].every((f) => typeof (x as Record<string, unknown>)[f] === 'string'))))
    errors.push('injuryRules: lista de { region, category, text }')
  if (Array.isArray(r.periodization) && Array.isArray(r.phases)) {
    const ids = new Set((r.phases as { id?: string }[]).map((p) => p.id))
    for (const w of r.periodization as { week?: number; phaseId?: string }[]) if (w.phaseId && !ids.has(w.phaseId)) errors.push(`periodization: a semana ${w.week} aponta para a fase ${w.phaseId}, que não está em phases`)
  }
  if (gaps !== undefined) {
    const ok = Array.isArray(gaps) && gaps.length <= 100 && gaps.every((g) => g && typeof g === 'object' && typeof (g as RulesGap).field === 'string' && (g as RulesGap).field.trim() && typeof (g as RulesGap).question === 'string' && (g as RulesGap).question.trim())
    if (!ok) errors.push('gaps: lista de { field, question } (até 100)')
  }
  return errors
}

/** O `rules.json` (fonte única) a partir das regras aceitas: o que faltou fica vazio, nunca suposto. */
export function sourceOf(slug: string, workId: string, rules: ProductRulesDraft): Record<string, unknown> {
  const r = rules as Record<string, unknown>
  const exercises = ((r.exercises as Record<string, unknown>[] | undefined) ?? []).map((e) => ({ id: slugOfName(String(e.name ?? 'exercicio')), ...e }))
  const splits = ((r.splits as Record<string, unknown>[] | undefined) ?? []).map((s, i) => ({ id: `${s.freq ?? 'x'}x-${i + 1}`, ...s }))
  return {
    generatorId: slug,
    product: slug,
    kind: 'base',
    origin: 'fonte-unica',
    sources: [`proposta aceita no agentic-nxt-agents (${workId})`],
    tiers: r.tiers ?? [],
    exercises,
    splits,
    phases: r.phases ?? [],
    periodization: r.periodization ?? [],
    constraints: r.constraints ?? {},
    ...(r.injuryRules ? { injuryRules: r.injuryRules } : {}),
    unparsed: [],
  }
}

// --- contexto do operador ---------------------------------------------------------

const FORMAT = `\`\`\`json
{
  "tiers": [{ "tier": "S", "label": "…", "role": "…", "reps": "…", "rest": "…" }],
  "exercises": [{ "name": "…", "tier": "S", "group": "…", "equipment": "…" }],
  "splits": [{ "freq": 3, "name": "…", "days": [{ "label": "A", "exercises": ["…"] }] }],
  "phases": [{ "id": "base", "name": "…", "deload": false }, { "id": "deload", "name": "…", "deload": true }],
  "periodization": [{ "week": 1, "phaseId": "base", "byTier": { "S": { "sets": "…", "reps": "…", "rir": "…" } } }],
  "constraints": { "weeks": { "kind": "fixed", "n": 4 }, "daysPerWeek": [2, 3], "durations": [30, 45] },
  "injuryRules": [{ "region": "…", "category": "…", "text": "…" }]
}
\`\`\``

const infoLine = (i: Info) =>
  [`nome: ${i.name ?? '— (pergunte)'}`, `slug: ${i.slug ?? '— (pergunte)'}`, `modalidade: ${i.modality ?? '— (pergunte)'}`, `família base: ${i.baseFamily ?? `— (pergunte: ${BASE_FAMILIES.join(', ')})`}`].join(' · ')

/** Primeira mensagem do operador do rascunho. */
export function draftBrief(w: WorkRecord, apiBase: string, auth: string, attached: WorkAttachment[]): string {
  const np = w.newProduct!
  const base = `${apiBase}/api/products/drafts/${w.id}`
  return [
    `## Produto novo — rascunho ${w.id}`,
    `Pedido da pessoa:\n\n${np.text ? `> ${np.text.replace(/\n/g, '\n> ')}` : '(sem texto: só anexos)'}`,
    `Dados do produto até agora: ${infoLine(np)}`,
    attached.length ? attachmentsBlock(attached) : 'Sem anexos: siga só com o texto do pedido.',
    [
      'O que fazer (você interpreta e propõe; quem decide é a pessoa):',
      attached.length
        ? `1. Para cada anexo, diga o que reconheceu e o que não reconheceu:\n   \`http POST ${base}/recognized${auth} <<'JSON'\` com \`{ "perAttachment": [{ "name": "<nome exato do anexo>", "recognized": ["…"], "unrecognized": ["…"] }] }\` no corpo (heredoc, fechando com \`JSON\`)`
        : '1. (sem anexos: pule o reconhecimento)',
      `2. Monte as regras propostas no formato do \`ProductRulesSchema\` (todos os campos opcionais): tiers, exercícios, splits, fases da periodização (com ou sem deload), periodização semana × tier e restrições (semanas, dias por semana, duração). Formato (os "…" são lugares, não valores — nunca copie exemplo):\n\n${FORMAT}`,
      `3. **Lacuna nunca é preenchida por suposição.** O que não estiver no pedido nem nos anexos fica FORA de rules e vira \`{ "field": "constraints.weeks", "question": "Quantas semanas tem o ciclo?" }\` em gaps — a tela mostra — com a pergunta.`,
      `4. Mande: \`http POST ${base}/rules${auth} <<'JSON'\` com \`{ "rules": { … }, "gaps": [ … ] }\` no corpo (heredoc, fechando com \`JSON\`). Se o app recusar, ele diz o motivo: corrija e mande de novo.`,
      '5. Pergunte à pessoa o nome, o slug (endereço no app, ex.: kettlebell-home), a modalidade e a família base (nxt-lift, nxt-strength-runners, nxt-run ou nenhuma) que ainda faltarem — ela responde na tela do produto novo.',
      '6. Resuma em linguagem simples o que propôs e o que perguntou, e espere. A pessoa revisa, pede correções ou aceita.',
    ].join('\n'),
    'Isto ainda é rascunho: não prepare worktree, não edite repo nenhum, nada de seed, deploy, push ou merge.',
  ].join('\n\n')
}

/** Contexto do trabalho `novo-produto` (depois do aceite), já com os worktrees. */
export function newProductBrief(w: WorkRecord, playbook: string): string {
  const np = w.newProduct!
  const gaps = np.gaps.length ? np.gaps.map((g) => `- ${g.field}: ${g.question}`).join('\n') : '- (nenhuma)'
  return [
    `## Trabalho novo-produto: ${np.name} (\`${np.slug}\`)`,
    `Modalidade: ${np.modality} · família base: ${np.baseFamily}. Pedido original:\n\n> ${(np.text || '(só anexos)').replace(/\n/g, '\n> ')}`,
    `Fonte única desde o início: \`skills/${np.slug}/rules.json\` no worktree do nxt-training-agents, já gravado pelo app com as regras que a pessoa aceitou (cópia em \`${np.rulesFile}\`). O que faltou ficou vazio — não preencha por conta própria.`,
    `Lacunas que a pessoa ainda precisa responder (pergunte antes de preencher):\n${gaps}`,
    `Playbook de produto novo (leia antes de começar): \`${playbook}\`. Siga esta ordem:`,
    [
      `1. Confira o \`skills/${np.slug}/rules.json\` e commite no worktree (primeiro commit do trabalho).`,
      '2. **Spec** do produto (metodologia, o que é prescrito, invariantes) no plano kb do trabalho → ⛔ **pare e peça a validação da pessoa**.',
      '3. **Protótipo** das telas (anamnese, preferências, resumo) → ⛔ **pare e peça a validação da pessoa**.',
      '4. Contrato (behaviors) do produto.',
      '5. Anamnese no app · 6. Preferências do plano · 7. Resumo do plano (nxt-app-workout).',
      '8. Workflow do n8n (nxt-app-workout) · 9. Workflow do Mastra (nxtapp-vps).',
      `10. Skill \`skills/${np.slug}/\` (lendo a fonte única) · 11. Script \`packages/nxt-${np.slug}-script\` (derivado da fonte única).`,
      '12. Rodar os cenários no Lab e chamar a pessoa para validar.',
    ].join('\n'),
    'Nada de seed, deploy, push ou merge: quem sobe é a pessoa, pelo roteiro de merge e deploy. Commite só nos worktrees.',
  ].join('\n\n')
}

// --- serviço ----------------------------------------------------------------------

export class DraftsService {
  constructor(private works: WorksService) {}

  private get d() {
    return this.works.d
  }

  private async draft(id: string): Promise<WorkRecord> {
    const w = await this.d.store.get(id)
    if (!w || w.kind !== 'novo-produto' || !w.newProduct) throw new WorkError(404, `rascunho de produto não encontrado: ${id}`)
    return w
  }

  private async openDraft(id: string): Promise<WorkRecord> {
    const w = await this.draft(id)
    if (!w.draft) throw new WorkError(409, `o rascunho ${id} já foi aceito (trabalho ${id})`)
    return w
  }

  private auth() {
    const t = this.d.operator.token
    return t ? ` x-nxtag-token:${t}` : ''
  }

  async create(input: DraftInput): Promise<{ draftId: string }> {
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 8000) : ''
    const info = infoOf(input)
    const staged = await this.works.staged(input.attachments)
    if (!text && !staged.length) throw new WorkError(400, 'descreva o produto ou anexe arquivos')
    const product = (info.baseFamily && FAMILY_PRODUCT[info.baseFamily]) || inferProduct(text)
    const created = await this.d.store.create((id) => ({
      id,
      title: `Produto novo: ${info.name ?? titleOf(text || 'a partir dos anexos')}`,
      product,
      ask: text || '(só anexos)',
      kind: 'novo-produto',
      draft: true,
      repos: [],
      branch: `nxtag/${id}-produto-novo`,
      kbPlan: { vault: this.d.kbVault, slug: `nxtag-${id}-produto-novo` },
      worktrees: [],
      sessions: [],
      runs: [],
      newProduct: { text, ...info, gaps: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }))
    const bound = await this.works.bindAttachments(created.id, staged)
    const w = await this.draft(created.id)
    const s = startOperator(w, this.d.operator, draftBrief(w, this.d.operator.apiBase, this.auth(), bound))
    await this.d.store.update(w.id, (r) => ({ ...r, sessions: [...r.sessions, s.id] }))
    return { draftId: w.id }
  }

  async view(id: string): Promise<DraftView> {
    const w = await this.draft(id)
    const np = w.newProduct!
    const events = (await Promise.all(w.sessions.map(async (s) => ({ s, ev: await this.d.readEvents(s).catch(() => []) }))))
    const messages = events.flatMap((x) => messagesFromEvents(x.ev, x.s)).filter((m) => m.role === 'operator' || (m.role === 'user' && !m.text.startsWith('## Produto novo')))
    const sid = w.sessions.at(-1)
    const live = sid ? this.d.operator.sessions.get(sid) : undefined
    const session: DraftView['session'] = live?.pendingPermissions().length ? 'waiting' : live && ['running', 'queued', 'starting'].includes(live.state) ? 'streaming' : 'idle'
    return {
      id: w.id,
      state: np.acceptedAt ? 'accepted' : np.revising ? 'revising' : np.rules ? 'proposed' : 'reading',
      text: np.text,
      ...(np.name ? { name: np.name } : {}),
      ...(np.slug ? { slug: np.slug } : {}),
      ...(np.modality ? { modality: np.modality } : {}),
      ...(np.baseFamily ? { baseFamily: np.baseFamily } : {}),
      attachments: (w.attachments ?? []).map(({ n, name, size, kind, warnings }) => ({ n, name, size, kind, warnings })),
      recognized: np.recognized ?? [],
      ...(np.rules ? { rules: np.rules } : {}),
      gaps: np.gaps,
      messages: messages.slice(-30),
      session,
      ...(np.acceptedAt ? { workId: w.id } : {}),
    }
  }

  /** O operador diz o que reconheceu e o que não reconheceu em cada anexo. */
  async recognized(id: string, body: { perAttachment?: unknown }): Promise<DraftView> {
    const w = await this.openDraft(id)
    const names = new Set((w.attachments ?? []).map((a) => a.name))
    const list = body.perAttachment
    const list2 = (x: unknown) => Array.isArray(x) && x.length <= 200 && x.every((s) => typeof s === 'string' && s.length <= 300)
    if (!Array.isArray(list) || !list.every((p) => p && typeof p === 'object' && typeof p.name === 'string' && list2(p.recognized ?? []) && list2(p.unrecognized ?? [])))
      throw new WorkError(400, 'perAttachment deve ser uma lista de { name, recognized: string[], unrecognized: string[] }')
    const unknown = (list as { name: string }[]).filter((p) => !names.has(p.name)).map((p) => p.name)
    if (unknown.length) throw new WorkError(400, `anexo desconhecido neste rascunho: ${unknown.join(', ')} (use o nome exato do anexo)`)
    const recognized = (list as { name: string; recognized?: string[]; unrecognized?: string[] }[]).map((p) => ({ name: p.name, recognized: p.recognized ?? [], unrecognized: p.unrecognized ?? [] }))
    await this.d.store.update(id, (r) => ({ ...r, newProduct: { ...r.newProduct!, recognized } }))
    return this.view(id)
  }

  /** O operador manda as regras propostas e as lacunas (validado pelo zod, campos opcionais). */
  async rules(id: string, body: { rules?: unknown; gaps?: unknown }): Promise<DraftView> {
    await this.openDraft(id)
    const errors = checkDraftRules(body.rules, body.gaps)
    if (errors.length) throw new WorkError(400, `regras propostas recusadas: ${errors.slice(0, 5).join('; ')}`, { errors })
    const gaps = ((body.gaps as RulesGap[] | undefined) ?? []).map((g) => ({ field: g.field.trim(), question: g.question.trim() }))
    await this.d.store.update(id, (r) => ({ ...r, newProduct: { ...r.newProduct!, rules: body.rules as ProductRulesDraft, gaps, revising: false } }))
    return this.view(id)
  }

  /** "Pedir correções": o texto vai ao operador do rascunho. */
  async revise(id: string, text: string): Promise<DraftView> {
    await this.openDraft(id)
    const t = text.trim()
    if (!t) throw new WorkError(400, 'escreva o que corrigir')
    await this.d.store.update(id, (r) => ({ ...r, newProduct: { ...r.newProduct!, revising: true } }))
    await this.works.send(
      id,
      `Pedidos de correção das regras propostas:\n\n${t}\n\nCorrija e mande de novo com POST /api/products/drafts/${id}/rules (o que continuar sem resposta segue como lacuna, com a pergunta).`,
    )
    return this.view(id)
  }

  /**
   * Aceitar: confere nome, slug, modalidade e família base, vira o trabalho `novo-produto`
   * (worktrees nos 3 repos), grava a fonte única no worktree do agents e reabre o
   * operador lá com o playbook.
   */
  async accept(id: string, body: DraftInput): Promise<{ workId: string }> {
    const w = await this.openDraft(id)
    const np = w.newProduct!
    if (!np.rules) throw new WorkError(409, 'o assistente ainda não mandou as regras propostas')
    const info = { ...np, ...infoOf(body) }
    const missing = [!info.name && 'nome', !info.slug && 'slug', !info.modality && 'modalidade', !info.baseFamily && 'família base'].filter(Boolean)
    if (missing.length) throw new WorkError(400, `falta: ${missing.join(', ')}`, { missing })
    const slug = info.slug!
    if ((PRODUCT_IDS as readonly string[]).includes(slug)) throw new WorkError(409, `já existe um produto ${slug}`)
    const taken = (await this.d.store.list()).find((x) => x.id !== id && !x.draft && !x.closedAt && x.kind === 'novo-produto' && x.newProduct?.slug === slug)
    if (taken) throw new WorkError(409, `o slug ${slug} já está em uso pelo trabalho ${taken.id}`)

    // regras aceitas na pasta do trabalho (fora dos repos)
    const source = sourceOf(slug, id, np.rules)
    const rulesFile = join(workHome(this.d.operator.dataDir, id), 'new-product', 'rules.json')
    await mkdir(dirname(rulesFile), { recursive: true })
    await writeFile(rulesFile, `${JSON.stringify(source, null, 2)}\n`, 'utf8')

    const before = w
    await this.d.store.update(id, ({ draft: _d, ...r }) => ({
      ...r,
      title: `Produto novo: ${info.name}`,
      product: FAMILY_PRODUCT[info.baseFamily!] ?? r.product,
      branch: `nxtag/${id}-${slug}`,
      kbPlan: { vault: r.kbPlan.vault, slug: `nxtag-${id}-${slug}` },
      newProduct: { ...r.newProduct!, name: info.name, slug, modality: info.modality, baseFamily: info.baseFamily, revising: false, acceptedAt: new Date().toISOString(), rulesFile },
    }))
    let next: WorkRecord
    try {
      next = (await this.works.ensureWorktrees(id, NEW_PRODUCT_REPOS)).next
    } catch (e) {
      // sem worktree o trabalho não existe: volta a ser rascunho
      await this.d.store.update(id, () => before)
      throw e
    }
    const agents = next.worktrees.find((x) => x.repo === 'agents')!.path
    const target = join(agents, 'skills', slug, 'rules.json')
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, `${JSON.stringify(source, null, 2)}\n`, 'utf8')
    const valid = ProductRulesSchema.safeParse(source)
    if (!valid.success) {
      const issues = valid.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`)
      await this.d.store.update(id, (r) => ({ ...r, newProduct: { ...r.newProduct!, gaps: [...r.newProduct!.gaps, ...issues.map((q) => ({ field: 'rules.json', question: `ainda não passa no zod — ${q}` }))] } }))
    }
    this.works.moveIntoWorktree((await this.d.store.get(id))!)
    return { workId: id }
  }
}

/** Caminho do playbook de produto novo (no vault-nxt). */
export const playbookPath = (roots: Parameters<typeof defaultVaultNxt>[0]) => join(defaultVaultNxt(roots) ?? join(homedir(), 'code', 'vault-nxt'), PLAYBOOK_REL)
