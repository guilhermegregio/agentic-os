// Feedback do run: nota 1–5 (0 = sem nota) + comentário no run, por dia (`sessionDay`) e
// por exercício (`ex-N`). Exporta no formato `feedback.json` do eval-viewer e vira a
// mensagem que vai para a conversa do operador do trabalho.
import { join } from 'node:path'
import { QualityError, type EvalViewerFeedback, type Rating, type RunFeedback, type RunLite, type RunValidation } from './types.js'

const MAX_COMMENT = 4000
const DAY_RE = /^[1-7]$/
const EX_RE = /^[\w-]{1,40}$/

export const emptyFeedback = (runId: string): RunFeedback => ({ runId, run: { score: 0, comment: '' }, days: {}, exercises: {} })

function rating(v: unknown, where: string): Rating {
  const r = (v ?? {}) as Partial<Rating>
  const score = Number(r.score ?? 0)
  if (!Number.isInteger(score) || score < 0 || score > 5) throw new QualityError(`${where}: nota deve ser 1–5 (0 = sem nota)`, 400)
  const comment = typeof r.comment === 'string' ? r.comment.trim() : ''
  if (comment.length > MAX_COMMENT) throw new QualityError(`${where}: comentário passa de ${MAX_COMMENT} caracteres`, 400)
  return { score, comment }
}

const filled = (r: Rating) => r.score > 0 || !!r.comment

function ratings(v: unknown, re: RegExp, where: string): Record<string, Rating> {
  if (v == null) return {}
  if (typeof v !== 'object' || Array.isArray(v)) throw new QualityError(`${where}: esperado objeto`, 400)
  const out: Record<string, Rating> = {}
  for (const [k, r] of Object.entries(v)) {
    if (!re.test(k)) throw new QualityError(`${where}: chave inválida ${k}`, 400)
    const x = rating(r, `${where}.${k}`)
    if (filled(x)) out[k] = x
  }
  return out
}

/** Valida o corpo do POST; o que já foi enviado ao agent continua registrado. */
export function normalizeFeedback(runId: string, body: unknown, prev: RunFeedback | null): RunFeedback {
  const b = (body ?? {}) as Partial<RunFeedback>
  if (b.runId && b.runId !== runId) throw new QualityError(`feedback é do run ${b.runId}, não de ${runId}`, 400)
  return {
    runId,
    run: rating(b.run, 'run'),
    days: ratings(b.days, DAY_RE, 'days'),
    exercises: ratings(b.exercises, EX_RE, 'exercises'),
    updatedAt: new Date().toISOString(),
    ...(prev?.sentToAgentAt ? { sentToAgentAt: prev.sentToAgentAt, sentToWork: prev.sentToWork } : {}),
  }
}

export const hasFeedback = (f: RunFeedback) => filled(f.run) || Object.keys(f.days).length > 0 || Object.keys(f.exercises).length > 0

const stars = (n: number) => (n ? `${n}/5` : 'sem nota')

type Ex = { id?: string; name?: string; name_br?: string }
type Wk = { sessionDay?: number; name?: string; exercises?: Ex[] }

const listOf = (run: Pick<RunLite, 'json'>, section: string): Wk[] => {
  const w = (run.json as Record<string, unknown> | null)?.[section]
  return Array.isArray(w) ? (w as Wk[]) : []
}
const workoutsOf = (run: Pick<RunLite, 'json'>) => listOf(run, 'workouts')
/** Os ids `ex-N` são únicos no plano todo (aquecimento, treino e mobilidade). */
const allSections = (run: Pick<RunLite, 'json'>) => ['workouts', 'warmup', 'mobility'].flatMap((s) => listOf(run, s).map((w) => ({ ...w, section: s })))

/** Linhas legíveis do feedback (dia e exercício com o nome do treino). */
export function feedbackLines(run: Pick<RunLite, 'json'>, f: RunFeedback): string[] {
  const ws = workoutsOf(run)
  const exName = (id: string) => {
    for (const w of allSections(run)) {
      const e = w.exercises?.find((x) => x.id === id)
      if (e) return `${e.name_br || e.name || id} (${id}, dia ${w.sessionDay}${w.section === 'workouts' ? '' : `, ${w.section}`})`
    }
    return id
  }
  const dayName = (d: string) => ws.find((w) => String(w.sessionDay) === d)?.name ?? `sessionDay ${d}`
  const out: string[] = []
  if (filled(f.run)) out.push(`- Run inteiro: ${stars(f.run.score)}${f.run.comment ? ` — ${f.run.comment}` : ''}`)
  for (const [d, r] of Object.entries(f.days).sort()) out.push(`- Dia ${dayName(d)}: ${stars(r.score)}${r.comment ? ` — ${r.comment}` : ''}`)
  for (const [id, r] of Object.entries(f.exercises)) out.push(`- Exercício ${exName(id)}: ${stars(r.score)}${r.comment ? ` — ${r.comment}` : ''}`)
  return out
}

/** `feedback.json` do eval-viewer: o run é o `eval-1-with_skill` da iteração que o grader corrigiu. */
export function toEvalViewer(run: Pick<RunLite, 'json'>, f: RunFeedback): EvalViewerFeedback {
  return { reviews: [{ run_id: 'eval-1-with_skill', feedback: feedbackLines(run, f).map((l) => l.slice(2)).join('\n'), timestamp: f.updatedAt ?? new Date().toISOString() }], status: 'complete' }
}

/** Markdown dos dias citados no feedback (ou da semana toda, se o feedback é do run). */
function relevantMarkdown(run: Pick<RunLite, 'markdown'>, f: RunFeedback): string {
  const md = run.markdown ?? ''
  const days = new Set(Object.keys(f.days))
  if (!days.size) return md
  const parts = md.split(/(?=^## )/m)
  const head = parts[0].startsWith('## ') ? '' : parts.shift()!
  const keep = parts.filter((p) => [...days].some((d) => p.includes(`(sessionDay=${d})`)))
  return [head.trim(), ...keep.map((p) => p.trim())].filter(Boolean).join('\n\n')
}

/** Mensagem para o operador: o run (entrada, versão, seed), as verificações e o feedback. */
export function operatorMessage(o: { run: RunLite; validation: RunValidation | null; feedback: RunFeedback; dataDir: string; maxMarkdown?: number }): string {
  const { run, validation: v, feedback: f } = o
  const shas = Object.entries(run.shas ?? {})
    .map(([k, s]) => `${k}@${s}`)
    .join(' ')
  const lines = [
    `Feedback do run ${run.id} (Testar → Run). Ajuste o trabalho para resolver o que está abaixo; depois eu clico em "rerun (mesma seed)" e comparo.`,
    '',
    '## Run',
    `- gerador: ${run.target.kind}:${run.target.id} · versão: ${run.source.kind === 'worktree' ? `trabalho ${run.source.workId}` : 'no ar (main)'}${shas ? ` · ${shas}` : ''}`,
    `- entrada: produto ${run.input.product}, semana ${run.input.semana}, seed ${run.seed}${run.input.includeWarmup ? ', com aquecimento' : ''}${run.input.includeMobility ? `, com mobilidade ${run.input.mobilityMinutes ?? ''} min` : ''}`,
    `- anamnese: ${JSON.stringify(run.input.anamnese)}`,
    `- registro completo (markdown + json): ${join(o.dataDir, 'runs', `${run.id}.json`)}`,
    '',
    '## Verificações',
  ]
  if (!v) lines.push('- (validação ainda não rodou)')
  else {
    const failed = v.expectations.filter((e) => !e.passed)
    lines.push(`- ${v.grader}: ${Math.round(v.passRate * 100)}% (${v.expectations.length - failed.length}/${v.expectations.length})${v.graderNote ? ` — ${v.graderNote}` : ''}`)
    for (const e of failed) lines.push(`- ✕ ${e.text} — ${e.evidence}`)
    if (!failed.length) lines.push('- todas passaram')
  }
  lines.push('', '## Feedback', ...(hasFeedback(f) ? feedbackLines(run, f) : ['- (sem notas nem comentários)']))
  const md = relevantMarkdown(run, f)
  const max = o.maxMarkdown ?? 12_000
  lines.push('', `## Treino${Object.keys(f.days).length ? ' (dias comentados)' : ''}`, '```markdown', md.length > max ? `${md.slice(0, max)}\n… (cortado; veja o registro completo)` : md, '```')
  return lines.join('\n')
}
