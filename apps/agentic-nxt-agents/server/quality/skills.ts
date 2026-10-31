// Qual skill do `nxt-training-agents` valida um run, e com que entrada. O grader de
// cada skill (`skills/<skill>/scripts/grade_runs.py`) lê `eval_metadata.json.inputs`
// (`freq`, `tempo`, `semana`, `lesoes`) e o `treino.md` da semana sem aquecimento nem
// mobilidade (essas seções têm skill e grader próprios).
import type { RunLite } from './types.js'

const PKG_SKILL: Record<string, string> = { beginer: 'nxt-lift-iniciante', intermediate: 'nxt-lift-intermediario', advanced: 'nxt-lift-avancado' }
const LEVEL_SKILL: Record<string, string> = { beginner: 'nxt-lift-iniciante', intermediate: 'nxt-lift-intermediario', advanced: 'nxt-lift-avancado' }

export type SkillMatch = { skill: string } | { skill: null; reason: string }

/**
 * Skill de um run de musculação. Script: o pacote manda (`nxt-lift-advanced-lesao-script`
 * → `nxt-lift-avancado-lesao`). Mastra: o nível e a lesão da anamnese, como o
 * `mapAnamnese` do Mastra (`injury = active` → agent "-lesao").
 */
export function skillOf(run: Pick<RunLite, 'target' | 'input'>): SkillMatch {
  const product = run.input?.product
  if (product !== 'weight-training') return { skill: null, reason: `sem grader de skill para ${product ?? 'produto desconhecido'} (só musculação tem grade_runs.py no formato dos scripts)` }
  if (run.target.kind === 'script') {
    const m = /^nxt-lift-(beginer|intermediate|advanced)(-lesao)?-script$/.exec(run.target.id)
    if (!m) return { skill: null, reason: `pacote ${run.target.id} não corresponde a uma skill` }
    return { skill: `${PKG_SKILL[m[1]]}${m[2] ?? ''}` }
  }
  const a = run.input.anamnese ?? {}
  const base = LEVEL_SKILL[String(a.skillLevel ?? '')]
  if (!base) return { skill: null, reason: `anamnese sem skillLevel reconhecido (${String(a.skillLevel ?? '—')})` }
  return { skill: a.injury === 'active' ? `${base}-lesao` : base }
}

const SECTION_RE = /^###\s+(.+?)\s*$/

/** Tira as seções `### Warmup` e `### Mobility` de cada dia (até o próximo `##`/`###`). */
export function stripAddons(markdown: string): string {
  const out: string[] = []
  let skipping = false
  for (const line of markdown.split('\n')) {
    const sec = SECTION_RE.exec(line)
    if (sec) skipping = /^(warm-?up|aquecimento|mobility|mobilidade)\b/i.test(sec[1])
    else if (/^##\s/.test(line)) skipping = false
    if (!skipping) out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/**
 * Entrada do grader a partir do cabeçalho do treino (`# Semana N`, `- Nx por semana`,
 * `- tempo N min`, `- lesões: a, b`), com o `json.metadata` e o pedido do run de reserva.
 */
export function graderInputs(run: Pick<RunLite, 'markdown' | 'json' | 'input'>): { freq: number; tempo: number; semana: number; lesoes?: string[] } {
  const md = run.markdown ?? ''
  const meta = ((run.json as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>
  const num = (re: RegExp, fallback: unknown) => {
    const m = re.exec(md)
    return m ? Number(m[1]) : Number(fallback)
  }
  const semana = num(/^#\s+Semana\s+(\d+)/im, meta.semana ?? run.input?.semana)
  const freq = num(/^-\s*(\d+)x por semana/im, meta.freq)
  const tempo = num(/^-\s*tempo\s+(\d+)\s*min/im, meta.tempo)
  const les = /^-\s*les(?:õ|o)es:\s*(.+)$/im.exec(md)?.[1]
  const lesoes = les
    ? les
        .split(/[,/]|\se\s/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : []
  return { freq, tempo, semana, ...(lesoes.length ? { lesoes } : {}) }
}
