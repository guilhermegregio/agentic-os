// Plano antes de editar (plano agentic-nxt-fluxo-do-trabalho): todo trabalho começa
// investigando só com leitura, o assistente manda um plano em linguagem simples e PARA.
// Nada é escrito (guard) e nenhum worktree é criado (prepare) antes do aceite; depois do
// aceite, só nos worktrees dos repos do plano.
//
// Trabalhos de regras com anexos e de produto novo usam a mesma estrutura: o plano
// deles é derivado da proposta (itens antes → depois) e das regras aceitas — o que já
// está gravado nos `works.json` de antes continua valendo sem migração.
import { REPO_KEYS, REPO_NAMES, type RepoKey, type Roots } from '@agentic-os/nxt-domain'
import { rulesCopies } from './rules.js'
import type { TestState } from './testing.js'
import type { SessionMessage, Stage, StageState, WorkPlan, WorkProgress, WorkRecord } from './types.js'

/** O guard e o prepare consultam isto: plano aceito, os repos dele e os worktrees do trabalho. */
export interface PlanGate {
  accepted: boolean
  repos: RepoKey[]
  worktrees: { repo: RepoKey; path: string }[]
}

export const PLAN_FIRST = 'aprove o plano primeiro'

const NONE: WorkPlan = { status: 'none', origin: 'plan', change: [], why: '', repos: [], files: [], test: [], revisions: [] }

const isRepo = (r: unknown): r is RepoKey => typeof r === 'string' && (REPO_KEYS as string[]).includes(r)

/** Repos que o change-set de regras toca (cópias do checklist que caem num repo NXT). */
function rulesRepos(w: WorkRecord): RepoKey[] {
  if (!w.rules) return []
  try {
    return [...new Set(rulesCopies(w.rules).map((c) => c.repo).filter(isRepo))]
  } catch {
    return []
  }
}

/**
 * O plano efetivo do trabalho. Gravado em `plan` (trabalho comum e regras sem anexos) ou
 * derivado: da `proposal` (regras com anexos) e do produto novo aceito.
 */
export function planOf(w: WorkRecord): WorkPlan {
  if (w.proposal) {
    const p = w.proposal
    return {
      status: p.status === 'waiting' ? 'none' : p.status,
      origin: 'proposal',
      change: p.items.map((i) => i.summary),
      why: w.ask,
      repos: rulesRepos(w),
      files: [],
      test: ['rules-parity verde no worktree para o gerador tocado'],
      revisions: p.revisions,
      questions: p.questions,
      ...(p.at ? { proposedAt: p.at } : {}),
      ...(p.acceptedAt ? { approvedAt: p.acceptedAt } : {}),
      ...(p.acceptedBy ? { approvedBy: p.acceptedBy } : {}),
    }
  }
  if (w.kind === 'novo-produto' && w.newProduct?.acceptedAt && !w.draft) {
    return {
      status: 'accepted',
      origin: 'new-product',
      change: [`Produto novo ${w.newProduct.name ?? ''}`.trim()],
      why: w.newProduct.text,
      repos: [...REPO_KEYS],
      files: [{ repo: 'agents', path: `skills/${w.newProduct.slug}/rules.json`, note: 'fonte única com as regras aceitas' }],
      test: [],
      revisions: [],
      approvedAt: w.newProduct.acceptedAt,
    }
  }
  return w.plan ? { ...NONE, ...w.plan } : NONE
}

export const planGateOf = (w: WorkRecord): PlanGate => {
  const p = planOf(w)
  return { accepted: p.status === 'accepted', repos: p.repos, worktrees: w.worktrees }
}

// --- o operador manda o plano --------------------------------------------------------

export type PlanInput = { change?: unknown; why?: unknown; repos?: unknown; files?: unknown; test?: unknown }

const MAX_LINES = 50
const texts = (v: unknown, field: string, min = 1): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new Error(`${field} deve ser uma lista de textos`)
  const out = (v as string[]).map((x) => x.trim()).filter(Boolean)
  if (out.length < min) throw new Error(`${field}: escreva pelo menos ${min === 1 ? 'uma linha' : `${min} linhas`}`)
  if (out.length > MAX_LINES) throw new Error(`${field}: no máximo ${MAX_LINES} linhas`)
  return out
}

/**
 * Valida o plano do operador. `repos` aceita `["agents"]` ou `[{ repo, why }]` (o motivo
 * de cada repo vai para `repoWhy`); cada arquivo é `{ repo, path, note }` de um repo do plano.
 */
export function checkPlan(input: PlanInput): Pick<WorkPlan, 'change' | 'why' | 'repos' | 'repoWhy' | 'files' | 'test'> {
  const change = texts(input.change, 'change (o que muda para o aluno)')
  const why = typeof input.why === 'string' ? input.why.trim() : ''
  if (!why) throw new Error('why: diga por quê, em linguagem simples')
  if (!Array.isArray(input.repos) || !input.repos.length) throw new Error(`repos: diga quais repos o plano toca (${REPO_KEYS.join(', ')})`)
  const repos: RepoKey[] = []
  const repoWhy: Partial<Record<RepoKey, string>> = {}
  for (const r of input.repos as unknown[]) {
    const key = typeof r === 'object' && r ? (r as { repo?: unknown }).repo : r
    if (!isRepo(key)) throw new Error(`repo desconhecido: ${JSON.stringify(key)} (use ${REPO_KEYS.join(', ')})`)
    if (!repos.includes(key)) repos.push(key)
    const reason = typeof r === 'object' && r ? (r as { why?: unknown }).why : undefined
    if (typeof reason === 'string' && reason.trim()) repoWhy[key] = reason.trim()
  }
  if (!Array.isArray(input.files)) throw new Error('files deve ser uma lista de { repo, path, note }')
  if (input.files.length > 200) throw new Error('files: no máximo 200 arquivos')
  const files = (input.files as unknown[]).map((f, i) => {
    const x = (f ?? {}) as { repo?: unknown; path?: unknown; note?: unknown }
    if (!isRepo(x.repo) || !repos.includes(x.repo)) throw new Error(`files[${i}]: o repo ${JSON.stringify(x.repo)} não está em repos`)
    const path = typeof x.path === 'string' ? x.path.trim() : ''
    if (!path || path.startsWith('/') || path.split('/').includes('..')) throw new Error(`files[${i}]: path relativo ao repo`)
    return { repo: x.repo, path, note: typeof x.note === 'string' ? x.note.trim() : '' }
  })
  const test = texts(input.test, 'test (como vai ser testado)')
  return { change, why, repos, ...(Object.keys(repoWhy).length ? { repoWhy } : {}), files, test }
}

/** Como mandar o plano (vai no system prompt do operador enquanto o plano não está aceito). */
export function planHowTo(id: string, apiBase: string, auth: string): string {
  return [
    'Como mandar o plano (linguagem simples — quem lê não é técnico):',
    '```',
    `http --ignore-stdin POST ${apiBase}/api/works/${id}/plan${auth} <<'JSON'`,
    '{ "change": ["o que muda para o aluno, uma frase por linha"],',
    '  "why": "por quê, em uma ou duas frases",',
    '  "repos": [ { "repo": "mastra", "why": "o script que escolhe os exercícios" } ],',
    '  "files": [ { "repo": "mastra", "path": "packages/<script>/src/<arquivo>.ts", "note": "o que muda nele" } ],',
    '  "test": ["como vai ser testado, um passo por linha"] }',
    'JSON',
    '```',
    'Depois de mandar, diga em uma frase o que propôs e **pare**: o app avisa quando a pessoa aprovar ou pedir ajuste.',
  ].join('\n')
}

// --- leituras da investigação -------------------------------------------------------

/** Quantos arquivos o operador já leu por repo, nas mains ("no ar"). */
export function readsOf(messages: SessionMessage[], roots: Roots): { repo: RepoKey; files: number }[] {
  const seen = new Map<RepoKey, Set<string>>()
  for (const m of messages) {
    if (m.role !== 'tool' || m.tool !== 'Read') continue
    const repo = REPO_KEYS.find((k) => m.text === roots[k] || m.text.startsWith(`${roots[k]}/`))
    if (!repo) continue
    if (!seen.has(repo)) seen.set(repo, new Set())
    seen.get(repo)!.add(m.text)
  }
  return REPO_KEYS.filter((k) => seen.has(k)).map((repo) => ({ repo, files: seen.get(repo)!.size }))
}

// --- as 7 etapas ----------------------------------------------------------------------

export const STAGE_LABELS = ['Investigar', 'Plano', 'Alterando', 'Testar', 'Sua validação', 'Pronto para produção', 'No ar'] as const

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export interface ProgressInput {
  plan: WorkPlan
  worktrees: number
  /** Arquivos alterados nos worktrees (somados). */
  changedFiles: number
  /** O checklist "Pronto para validar" fechou (passo derivado ≥ 5). */
  readyClosed: boolean
  /** Última alteração × seu último teste com este trabalho. */
  test: TestState & { tested: boolean }
  ship?: { approvedAt: string; approvedBy: string }
  publishedAt?: string
  reads: { repo: RepoKey; files: number }[]
}

/**
 * Etapas do trabalho, cada uma com o fato (feita), o que está acontecendo (atual) ou o
 * que o app cobra para chegar lá (futura). A atual é a primeira que não está feita.
 */
export function progressOf(i: ProgressInput): WorkProgress {
  const accepted = i.plan.status === 'accepted'
  const changed = i.changedFiles > 0
  const facts = `${plural(i.worktrees, 'worktree criado', 'worktrees criados')} · ${plural(i.changedFiles, 'arquivo alterado', 'arquivos alterados')}`
  const read = i.reads.length ? i.reads.map((r) => `${plural(r.files, 'arquivo lido', 'arquivos lidos')} em ${REPO_NAMES[r.repo]}`).join(' · ') : 'nenhum arquivo lido ainda'

  // trabalho de antes deste fluxo já validado: as etapas até "Testar" contam como feitas
  const shipped = !!i.ship
  const done = [
    i.plan.status !== 'none' || changed || shipped,
    accepted || shipped,
    (accepted && changed) || shipped,
    (i.readyClosed && accepted) || shipped,
    shipped,
    !!i.publishedAt,
    !!i.publishedAt,
  ]
  const current = done.findIndex((d) => !d)
  const state = (k: number): StageState => (done[k] ? 'done' : k === current ? 'current' : 'todo')

  const texts: string[] = [
    // Investigar
    done[0] ? `investigou só lendo · ${read}` : `investigando — só leitura · nada é alterado nesta etapa · ${read}`,
    // Plano
    accepted
      ? `aprovado por você`
      : shipped
        ? 'sem plano registrado (trabalho de antes deste fluxo)'
        : changed
        ? `falta o plano aprovado — já há ${plural(i.changedFiles, 'arquivo alterado', 'arquivos alterados')} e nenhuma escrita nova até você aprovar`
        : i.plan.status === 'proposed'
          ? 'esperando você aprovar ou pedir ajuste · nada é alterado antes do seu aceite'
          : i.plan.status === 'revising'
            ? 'ajuste pedido — o assistente está refazendo o plano'
            : 'o assistente manda o plano em linguagem simples e para até você decidir',
    // Alterando
    shipped && !accepted ? facts : !accepted ? (changed ? `${facts} — travado até você aprovar o plano` : 'travado até você aprovar o plano') : !i.worktrees ? 'o assistente está criando os worktrees dos repos do plano' : facts,
    // Testar
    done[3]
      ? i.test.tested
        ? 'testado por você depois da última alteração · "Pronto para validar" fechado'
        : '"Pronto para validar" fechado'
      : !(accepted && changed)
        ? 'cobra um teste seu depois da última alteração'
        : i.test.tested
          ? 'testado por você depois da última alteração · falta fechar o "Pronto para validar"'
          : i.test.lastHumanTestAt
            ? 'seu último teste é de antes da última alteração — teste de novo com este trabalho'
            : 'falta você testar com este trabalho depois da última alteração',
    // Sua validação
    i.ship ? `validado por ${i.ship.approvedBy}` : done[3] ? 'pronto para você validar' : 'abre quando o "Pronto para validar" fechar',
    // Pronto para produção
    i.publishedAt ? 'mergeado na main e publicado' : i.ship ? 'falta mergear na main e publicar' : 'vem depois da sua validação',
    // No ar
    i.publishedAt ? 'na main — é o que os alunos recebem' : 'vem depois que você mergeia e publica',
  ]
  const at: (string | undefined)[] = [i.plan.proposedAt, i.plan.approvedAt, i.test.lastChangeAt, i.test.tested ? i.test.lastHumanTestAt : undefined, i.ship?.approvedAt, i.publishedAt, i.publishedAt]
  const stages: Stage[] = STAGE_LABELS.map((label, k) => ({ label, state: state(k), text: texts[k], ...(done[k] && at[k] ? { at: at[k] } : {}) }))

  const phase: WorkProgress['phase'] = (['investigando', 'plano', 'alterando', 'testando', 'validando', 'pronto', 'no-ar'] as const)[current < 0 ? 6 : current]
  const headline =
    current === 0
      ? 'investigando — só leitura. Nada é alterado nesta etapa.'
      : current === 1
        ? changed
          ? `falta o plano aprovado — ${facts}. Nenhuma escrita nova até você aprovar um plano.`
          : i.plan.status === 'proposed'
            ? 'plano para você aprovar — o assistente está parado esperando você. Nada é alterado antes do seu aceite.'
            : i.plan.status === 'revising'
              ? 'ajuste pedido — o assistente está refazendo o plano. A escrita continua travada.'
              : 'o assistente está montando o plano. Nada é alterado antes do seu aceite.'
        : texts[current < 0 ? 6 : current]
  return { phase, headline, current: current < 0 ? 7 : current + 1, reads: i.reads, stages }
}
