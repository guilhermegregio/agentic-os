// Proposta de mudança de regras a partir de anexos: o operador lê os anexos, monta os
// itens (cada um com a origem) e as perguntas; a pessoa revisa e aceita ou pede
// correções. Aceitar vira o change-set do trabalho `regras` (checklist e rules-parity
// como na T06). Antes do aceite nada vai ao worktree: o app nem prepara worktree.
//
// Cada item é validado como as mudanças da tela "mudar regras" (`validateChanges` da
// T06: nome da lista curada, tier existente, semana em 1..N) contra a regra da MAIN.
import { readVideoCatalog, rulesReader, type ProductRules, type Roots } from '@agentic-os/nxt-domain'
import { describeChange, validateChanges, type CatalogEntry } from '../rules/changes.js'
import type { RuleChange } from '../rules/types.js'
import type { Proposal, WorkRecord } from './types.js'

/** O que a validação precisa do gerador: a regra na main, o catálogo do app e se há fonte única. */
export type RulesCheckFn = (generator: string) => Promise<{ rules: ProductRules; catalog: CatalogEntry[] | null; hasSource: boolean }>

export const defaultRulesCheck =
  (roots: Roots): RulesCheckFn =>
  async (generator) => {
    const r = await rulesReader(roots, { vaultNxt: null }).resolve(generator)
    const list = await readVideoCatalog(roots.mastra)
    return {
      rules: r.rules,
      hasSource: r.origin === 'fonte-unica',
      catalog: list && list.map(({ name, group, video }) => ({ name, ...(group ? { group } : {}), video })),
    }
  }

export const FROM_REQUEST = 'pedido'
export const FROM_CURRENT = 'regras atuais'

/** Origens aceitas num item: os nomes dos anexos do trabalho, o pedido e as regras atuais. */
export const allowedFrom = (w: Pick<WorkRecord, 'attachments'>) => new Set([...(w.attachments ?? []).map((a) => a.name), FROM_REQUEST, FROM_CURRENT])

export type ProposalInput = { items?: unknown; questions?: unknown }
export type ProposalCheck = { proposal?: Pick<Proposal, 'items' | 'questions'>; rejected: { index: number; reason: string }[] }

const MAX_ITEMS = 200
const MAX_QUESTIONS = 50

/** Valida a proposta: `from` obrigatório e conhecido em cada item e cada mudança contra a main. */
export function checkProposal(w: Pick<WorkRecord, 'attachments'>, check: Awaited<ReturnType<RulesCheckFn>>, input: ProposalInput): ProposalCheck {
  const rejected: ProposalCheck['rejected'] = []
  if (!Array.isArray(input.items)) return { rejected: [{ index: -1, reason: 'items deve ser uma lista de { change, from }' }] }
  if (input.items.length > MAX_ITEMS) return { rejected: [{ index: -1, reason: `no máximo ${MAX_ITEMS} itens por proposta` }] }
  const questions = input.questions === undefined ? [] : input.questions
  if (!Array.isArray(questions) || questions.some((q) => typeof q !== 'string')) return { rejected: [{ index: -1, reason: 'questions deve ser uma lista de textos' }] }
  if (questions.length > MAX_QUESTIONS) return { rejected: [{ index: -1, reason: `no máximo ${MAX_QUESTIONS} perguntas` }] }

  const ok = allowedFrom(w)
  const items = input.items as { change?: unknown; from?: unknown }[]
  items.forEach((it, index) => {
    const from = typeof it?.from === 'string' ? it.from.trim() : ''
    if (!from) rejected.push({ index, reason: `item ${index + 1}: diga de onde veio (from = nome de um anexo do trabalho, "${FROM_REQUEST}" ou "${FROM_CURRENT}")` })
    else if (!ok.has(from)) rejected.push({ index, reason: `item ${index + 1}: origem desconhecida “${from}” (use o nome de um anexo do trabalho, "${FROM_REQUEST}" ou "${FROM_CURRENT}")` })
  })
  const v = validateChanges(check.rules, check.catalog, items.map((it) => it?.change))
  for (const r of v.rejected) rejected.push({ index: r.index, reason: r.index >= 0 ? `item ${r.index + 1}: ${r.reason}` : r.reason })
  if (rejected.length) return { rejected: rejected.sort((a, b) => a.index - b.index) }
  // sem recusa, `v.changes` está alinhado 1:1 com os itens (normalizado: nome limpo, `from` lido da main)
  return {
    rejected,
    proposal: {
      items: v.changes.map((change: RuleChange, i) => ({ change, from: (items[i].from as string).trim(), summary: describeChange(change) })),
      questions: (questions as string[]).map((q) => q.trim()).filter(Boolean),
    },
  }
}

/** Contexto do operador num trabalho `regras` aberto com anexos (antes da proposta). */
export function proposalBrief(w: Pick<WorkRecord, 'id'> & { rules: { generator: string } }, apiBase: string, auth: string, manual: string[]): string {
  return [
    `## Trabalho de regras a partir de anexos (${w.rules.generator})`,
    'Leia os anexos e o pedido e **proponha** a mudança item a item. Quem decide é a pessoa: nada é aplicado antes de ela revisar e aceitar, e o app não prepara worktree antes do aceite.',
    manual.length ? `A pessoa já marcou na tela (inclua na proposta com from "${FROM_REQUEST}" se ainda fizer sentido):\n${manual.map((m) => `- ${m}`).join('\n')}` : '',
    [
      'Como mandar a proposta:',
      '```',
      `http --ignore-stdin POST ${apiBase}/api/works/${w.id}/proposal${auth} <<'JSON'`,
      '{ "items": [ { "change": { "kind": "tier", "exercise": "Afundo BW", "from": "B", "to": "A" }, "from": "<nome do anexo>" } ],',
      '  "questions": [ "Na foto, a semana 4 diz 3 ou 4 séries?" ] }',
      'JSON',
      '```',
      `- \`change\`: \`add\` { exercise, tier, group? } · \`remove\` { exercise } · \`tier\` { exercise, from, to } · \`period\` { week, field: sets|reps|rir, tier, from, to };`,
      `- \`from\`: o nome exato do anexo de onde veio, "${FROM_REQUEST}" ou "${FROM_CURRENT}" — item sem origem é recusado;`,
      '- nome de exercício: só da lista do catálogo do app, exato; semana dentro do ciclo do gerador;',
      '- o que não entender (foto ruim, PDF sem tabela, planilha antiga) vai em `questions`, **nunca** vira valor inventado;',
      '- se o app recusar, ele diz o motivo de cada item: corrija e mande de novo.',
    ].join('\n'),
    'Depois de mandar, diga à pessoa em linguagem simples o que propôs e o que perguntou, e espere. Nada de seed, deploy, push ou merge.',
  ]
    .filter(Boolean)
    .join('\n\n')
}
