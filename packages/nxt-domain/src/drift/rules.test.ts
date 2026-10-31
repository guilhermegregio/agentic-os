// cycle-weeks (regra pura e leitura dos arquivos) e rules-parity; por fim, os dois contra
// as mains reais (~/code ou NXT_CODE_DIR) — pulado se os repos não existirem.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { defaultRoots, gitInfos } from '../registry.js'
import { rulesReader } from '../rules/resolve.js'
import { clampWraps, cycleWeeks, cycleWeeksCheck, n8nMacroRange, rulesParityCheck, semanaMax, zodWeekRange, type CycleWeeksInput } from './rules.js'

const weeks = (n: number, deloadName: string) => Array.from({ length: n }, (_, i) => ({ week: i + 1, phase: i + 1 === n ? deloadName : `Fase ${i + 1}`, deload: i + 1 === n }))
const main = (): CycleWeeksInput => ({
  levels: [
    { label: 'iniciante', rule: 6, ruleOrigin: 'script', script: 6, weeks: weeks(6, 'Deload Ativo') },
    { label: 'intermediário', rule: 5, ruleOrigin: 'script', script: 5, weeks: weeks(5, 'Deload Estruturado') },
    { label: 'avançado', rule: 6, ruleOrigin: 'script', script: 6, weeks: weeks(6, 'Deload') },
  ],
  clampWraps: false,
  mastra: { min: 1, max: 6 },
  n8n: { min: 8, max: 12 },
  n8nPassesWeek: true,
  unread: [],
})

test('cycle-weeks: o cenário da main fica com problema e explica em português simples', () => {
  const c = cycleWeeks(main())
  assert.equal(c.id, 'cycle-weeks')
  assert.equal(c.ok, false)
  assert.equal(
    c.summary,
    'O macrociclo do n8n tem de 8 a 12 semanas, o workflow do Mastra aceita no máximo 6 e, acima do limite, a semana não volta para a S1 (no intermediário, da S6 em diante cai sempre no deload).',
  )
  // lado a lado: regra, script, Mastra e n8n
  assert.ok(c.details.includes('intermediário: regra 5 (do script) · script 5 · Mastra 1–6 · n8n 8–12 · fica sempre na S5 (Deload Estruturado, deload) — não volta para a S1'), c.details.join('\n'))
  assert.ok(c.details.some((d) => d === 'problema: intermediário: o Mastra aceita até a S6 e o ciclo tem 5'))
})

test('cycle-weeks: tudo alinhado (n8n ≤ Mastra = N, clamp volta para a S1) fica ok', () => {
  const i = main()
  i.levels = i.levels.map((l) => ({ ...l, rule: 6, script: 6, weeks: weeks(6, 'Deload') }))
  i.clampWraps = true
  i.n8n = { min: 6, max: 6 }
  const c = cycleWeeks(i)
  assert.equal(c.ok, true, c.details.join('\n'))
  assert.match(c.details[1], /volta para a S1$/)
})

test('cycle-weeks: fonte única com N diferente do SEMANA_MAX e arquivo não lido viram problema', () => {
  const i = main()
  i.levels[0] = { ...i.levels[0], rule: 8, ruleOrigin: 'fonte-unica' }
  i.mastra = null
  i.unread = ['semana do zod em nxtapp-vps:x.ts']
  const c = cycleWeeks(i)
  assert.equal(c.ok, false)
  assert.ok(c.details.includes('problema: iniciante: a regra tem 8 semanas e o SEMANA_MAX do script 6'))
  assert.ok(c.details.includes('problema: não deu para ler: semana do zod em nxtapp-vps:x.ts'))
})

test('cycle-weeks: leitura de SEMANA_MAX, clampSemana, zod do Mastra e macrociclo do n8n', () => {
  const gen = `const SEMANA_MAX: Record<NivelBase, number> = {\n  iniciante: 6,\n  intermediario: 5,\n  avancado: 6,\n};\nexport function clampSemana(nivel: Nivel, semana: number): number {\n  const max = SEMANA_MAX[nivelBase(nivel)];\n  if (semana <= max) return semana;\n  return max;\n}\n`
  assert.deepEqual(semanaMax(gen), { iniciante: 6, intermediario: 5, avancado: 6 })
  assert.equal(clampWraps(gen), false)
  assert.equal(clampWraps(gen.replace('return max;', 'return ((semana - 1) % max) + 1;')), true)
  assert.equal(clampWraps('nada aqui'), null)
  assert.deepEqual(zodWeekRange('  semana: z.number().int().min(1).max(6),'), { min: 1, max: 6 })
  assert.deepEqual(zodWeekRange('  semana: z.int().min(1).max(6),'), { min: 1, max: 6 })
  assert.equal(zodWeekRange('  semana: z.number().int(),'), null)
  assert.deepEqual(n8nMacroRange('{"name":"total_weeks","type":"number","description":"Número de semanas do plano (entre 8 e 12)"}'), { min: 8, max: 12 })
})

test('cycle-weeks: repos sem os arquivos não quebram, só ficam com problema', async () => {
  const empty = join(homedir(), '.nao-existe-nxt')
  const roots = { app: empty, mastra: empty, agents: empty }
  const c = await cycleWeeksCheck(roots, rulesReader(roots, { vaultNxt: null }))
  assert.equal(c.ok, false)
  assert.ok(c.details.some((d) => /^problema: não deu para ler: SEMANA_MAX/.test(d)))
})

// ---------------------------------------------------------------------------

const codeDir = process.env.NXT_CODE_DIR ?? join(homedir(), 'code')
const roots = defaultRoots(codeDir)
const skip = !(existsSync(roots.mastra) && existsSync(roots.agents) && existsSync(roots.app)) && `repos NXT não encontrados em ${codeDir}`

test('real: cycle-weeks com problema e rules-parity listando o avançado, sem escrever nos repos', { skip }, async (t) => {
  const before = await gitInfos(roots)
  try {
    const reader = rulesReader(roots)
    const cw = await cycleWeeksCheck(roots, reader)
    assert.equal(cw.ok, false)
    assert.match(cw.summary, /o macrociclo do n8n tem de 8 a 12 semanas/i)
    assert.match(cw.summary, /o workflow do Mastra aceita no máximo 6/)
    assert.match(cw.summary, /a semana não volta para a S1 \(no intermediário, da S6 em diante cai sempre no deload\)/)
    for (const l of ['iniciante: regra 6', 'intermediário: regra 5', 'avançado: regra 6']) assert.ok(cw.details.some((d) => d.startsWith(l)), l)

    const rp = await rulesParityCheck(reader)
    assert.equal(rp.id, 'rules-parity')
    assert.equal(rp.ok, false)
    const adv = rp.details.find((d) => d.startsWith('Musculação — avançado: exercícios na skill e não no script'))
    assert.ok(adv, rp.details.join('\n'))
    t.diagnostic(adv)
    for (const label of ['Musculação — iniciante', 'Força para Corredores', 'Corrida']) assert.ok(rp.details.some((d) => d.startsWith(`${label} contra o script`)), label)
  } finally {
    const after = await gitInfos(roots)
    for (const r of ['app', 'mastra', 'agents'] as const) assert.deepEqual(after[r].changes, before[r].changes, `${r}: git status mudou`)
  }
})
