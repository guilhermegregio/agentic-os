// Checagens por arquivo: pacote da skill (dist × specs), skill × script e caminhos do
// grader citados nos `verify.ts` dos scripts.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { scripts, skills } from '../catalog.js'
import { AGENTS, MASTRA } from '../products.js'
import type { Roots } from '../registry.js'
import { REPO_NAMES } from '../registry.js'
import { read } from '../source.js'
import type { DriftCheck } from '../types.js'

type Check = Omit<DriftCheck, 'checkedAt'>

const sha256 = async (path: string) => createHash('sha256').update(await readFile(path)).digest('hex')
const skillFiles = async (dir: string) => (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.skill')).sort()

/** `agents/dist/*.skill` × `mastra/specs/*.skill`: mesmo nome tem que ter o mesmo sha256. */
export async function skillBundle(roots: Roots): Promise<Check> {
  const distDir = join(roots.agents, AGENTS.dist)
  const specsDir = join(roots.mastra, MASTRA.specs)
  const [dist, specs] = await Promise.all([skillFiles(distDir), skillFiles(specsDir)])
  const differ: string[] = []
  const details: string[] = []
  let same = 0
  for (const f of dist.filter((x) => specs.includes(x))) {
    const [a, b] = await Promise.all([sha256(join(distDir, f)), sha256(join(specsDir, f))])
    if (a === b) same++
    else {
      differ.push(f)
      details.push(`${f}: ${REPO_NAMES.agents}/${AGENTS.dist} sha256 ${a.slice(0, 12)}… ≠ ${REPO_NAMES.mastra}/${MASTRA.specs} sha256 ${b.slice(0, 12)}…`)
    }
  }
  const onlyDist = dist.filter((x) => !specs.includes(x))
  const onlySpecs = specs.filter((x) => !dist.includes(x))
  if (same) details.push(`${same} skill(s) batem`)
  if (onlyDist.length) details.push(`só em ${REPO_NAMES.agents}/${AGENTS.dist}: ${onlyDist.join(', ')}`)
  if (onlySpecs.length) details.push(`só em ${REPO_NAMES.mastra}/${MASTRA.specs}: ${onlySpecs.join(', ')}`)
  return {
    id: 'skill-bundle',
    title: `Skill empacotada (dist/*.skill) = cópia no ${REPO_NAMES.mastra}`,
    ok: differ.length === 0,
    summary: differ.length ? `${differ.join(', ')} difere entre ${REPO_NAMES.agents} e ${REPO_NAMES.mastra}` : `${same} skill(s) empacotadas iguais nos dois repos`,
    details,
  }
}

const pct = (n: number | null) => (n == null ? '—' : `${Math.round(n * 100)}%`)

/**
 * Para cada script que reimplementa uma skill: a skill existe, tem pass-rate no grader
 * (último run) e o script tem `verify.ts`. O verify não é executado aqui — ele escreve
 * arquivos; o resultado dele é da tela Qualidade.
 */
export async function skillVsScript(roots: Roots): Promise<Check> {
  const [sk, sc] = await Promise.all([skills(roots.agents), scripts(roots.mastra)])
  const problems: string[] = []
  const details: string[] = []
  for (const s of sc) {
    if (!s.skill) {
      details.push(`${s.name}: não reimplementa skill (motor próprio)${s.hasVerify ? ' · verify.ts presente' : ''}`)
      continue
    }
    const skill = sk.find((x) => x.name === s.skill)
    const issues: string[] = []
    if (!skill) issues.push(`skill ${s.skill} não existe em ${REPO_NAMES.agents}`)
    else if (skill.passRate.last == null) issues.push('skill sem pass-rate do grader (evaluations/*/last)')
    if (!s.hasVerify) issues.push('script sem scripts/verify.ts')
    if (skill?.passRate.last != null && skill.passRate.base != null && skill.passRate.last < skill.passRate.base)
      issues.push(`skill piorou: ${pct(skill.passRate.base)} (base) → ${pct(skill.passRate.last)} (last)`)
    const line = `${s.name} ↔ ${s.skill}: skill ${pct(skill?.passRate.last ?? null)} (last, ${skill?.evals ?? 0} evals) · verify.ts ${s.hasVerify ? 'presente' : 'ausente'}`
    details.push(issues.length ? `${line} — ${issues.join('; ')}` : line)
    if (issues.length) problems.push(s.name)
  }
  return {
    id: 'skill-vs-script',
    title: 'Skill × script: grader da skill e verify do script',
    ok: problems.length === 0,
    summary: problems.length ? `${problems.length} script(s) sem par completo com a skill: ${problems.join(', ')}` : `${sc.filter((s) => s.skill).length} script(s) com skill avaliada e verify`,
    details,
  }
}

/**
 * Avalia os `const X = resolve(...)/join(...)` de um verify.ts (com `HERE` = pasta do
 * arquivo) e devolve os que apontam para um `grade_runs.py`.
 */
export function graderPaths(src: string, file: string): { name: string; path: string | null; expr: string }[] {
  const vals = new Map<string, string>()
  const out: { name: string; path: string | null; expr: string }[] = []
  for (const m of src.matchAll(/const\s+(\w+)\s*=\s*([^;\n]+)/g)) {
    const [, name, expr] = m
    let value: string | null = null
    if (/dirname\(\s*fileURLToPath\(\s*import\.meta\.url\s*\)\s*\)/.test(expr)) value = dirname(file)
    else {
      const call = /^(resolve|join)\((.*)\)$/.exec(expr.trim())
      if (call) {
        const parts = call[2].split(',').map((a) => a.trim())
        const resolved = parts.map((a) => (/^['"]([^'"]*)['"]$/.exec(a)?.[1] ?? vals.get(a) ?? null))
        if (resolved.every((x): x is string => x != null)) value = call[1] === 'resolve' ? resolve(...resolved) : join(...resolved)
      }
    }
    if (value != null) vals.set(name, value)
    if (/grade_runs\.py/.test(expr) || /GRADER/.test(name)) out.push({ name, path: value, expr: expr.trim() })
  }
  return out
}

/** Caminhos do grader citados nos `verify.ts` dos scripts que não existem. */
export async function verifyPaths(roots: Roots): Promise<Check> {
  const sc = await scripts(roots.mastra)
  const broken: string[] = []
  const details: string[] = []
  for (const s of sc.filter((x) => x.hasVerify)) {
    const rel = `${s.dir}/scripts/verify.ts`
    const src = (await read(roots.mastra, rel)) ?? ''
    const graders = graderPaths(src, join(roots.mastra, rel))
    if (!graders.length) {
      details.push(`${s.name}: verify sem grader externo`)
      continue
    }
    for (const g of graders) {
      const shown = g.path ? relative(roots.mastra, g.path) || '.' : g.expr
      if (g.path && existsSync(g.path)) details.push(`${s.name}: ${g.name} → ${shown} (existe)`)
      else {
        broken.push(s.name)
        details.unshift(`${s.name}/scripts/verify.ts: ${g.name} → ${shown} não existe`)
      }
    }
  }
  return {
    id: 'verify-paths',
    title: 'Verificação automática dos scripts roda',
    ok: broken.length === 0,
    summary: broken.length ? `${broken.length} script(s) apontam para um grade_runs.py que não existe` : 'Todo verify.ts acha o grader',
    details,
  }
}
