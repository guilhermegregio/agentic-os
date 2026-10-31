// Regras contra as mains reais (~/code ou NXT_CODE_DIR). Pulado se os repos não
// existirem. Só lê: o `git status` dos 3 repos tem que ser o mesmo antes e depois.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { defaultRoots, gitInfos } from '../registry.js'
import { copiesOf } from './copies.js'
import { rulesFromScript } from './from-script.js'
import { rulesFromSkill } from './from-skill.js'
import { GENERATORS } from './generators.js'
import { ProductRulesSchema } from './schema.js'
import type { ProductRules } from './types.js'

const codeDir = process.env.NXT_CODE_DIR ?? join(homedir(), 'code')
const roots = defaultRoots(codeDir)
const vaultNxt = join(codeDir, 'vault-nxt')
const present = existsSync(roots.mastra) && existsSync(roots.agents)
const skip = !present && `repos NXT não encontrados em ${codeDir}`

const valid = (r: ProductRules) => {
  const v = ProductRulesSchema.safeParse(r)
  assert.ok(v.success, v.success ? '' : `${r.generatorId}/${r.origin}: ${JSON.stringify(v.error.issues.slice(0, 5))}`)
}

test('regras reais: script e skill dos 8 geradores na main, sem escrever nos repos', { skip }, async (t) => {
  const before = await gitInfos(roots)
  try {
    const script: Record<string, ProductRules> = {}
    const skill: Record<string, ProductRules | null> = {}
    for (const g of GENERATORS) {
      script[g.id] = await rulesFromScript(roots, g.id)
      skill[g.id] = await rulesFromSkill(roots, g.id)
      valid(script[g.id])
      if (g.skill) valid(skill[g.id]!)
      else assert.equal(skill[g.id], null, `${g.id} não tem skill`)
    }

    // lista curada: iniciante 66 = 66, intermediário 94 = 94 (skill × script)
    assert.equal(script['nxt-lift-iniciante'].exercises.length, 66)
    assert.equal(skill['nxt-lift-iniciante']!.exercises.length, 66)
    assert.equal(script['nxt-lift-intermediario'].exercises.length, 94)
    assert.equal(skill['nxt-lift-intermediario']!.exercises.length, 94)

    // iniciante e intermediário: nada ficou sem entender, nas duas cópias
    for (const id of ['nxt-lift-iniciante', 'nxt-lift-intermediario'])
      for (const r of [script[id], skill[id]!]) assert.deepEqual(r.unparsed, [], `${id}/${r.origin}`)

    // semanas 6/5/6, nas duas cópias; deload só onde nomeado
    for (const [id, n] of [['nxt-lift-iniciante', 6], ['nxt-lift-intermediario', 5], ['nxt-lift-avancado', 6]] as const) {
      for (const r of [script[id], skill[id]!]) {
        assert.deepEqual(r.constraints.weeks, { kind: 'fixed', n }, `${id}/${r.origin}`)
        assert.equal(r.periodization.length, n)
        assert.deepEqual(r.phases.filter((p) => p.deload).map((p) => r.periodization.find((w) => w.phaseId === p.id)!.week), [n], `${id}/${r.origin}: deload na última semana`)
      }
    }

    // Força p/ Corredores: dias [2, 3], durações e ciclo do script, sem fase de deload
    const sr = script['nxt-strength-runners']
    assert.deepEqual(sr.constraints.daysPerWeek, [2, 3])
    assert.deepEqual(sr.constraints.durations, [30, 45, 60, 90])
    assert.deepEqual(sr.constraints.weeks, { kind: 'range', min: 4, max: 12, default: 8, byRaceDate: true })
    assert.deepEqual(sr.phases.map((p) => p.name), ['BASE', 'INTENSIFICACAO', 'TRANSFORMACAO', 'POLIMENTO'])
    assert.ok(sr.phases.every((p) => !p.deload))

    // Corrida: semanas pela data da prova, métodos e templates nas duas cópias
    for (const r of [script['nxt-run'], skill['nxt-run']!]) {
      assert.deepEqual(r.constraints.weeks, { kind: 'race' })
      assert.ok(r.running!.methods.length > 0 && r.running!.templates.length > 0, r.origin)
    }

    // -lesao: status por região nas duas cópias
    for (const id of ['nxt-lift-iniciante-lesao', 'nxt-lift-intermediario-lesao', 'nxt-lift-avancado-lesao']) {
      assert.ok(script[id].exercises.some((e) => Object.values(e.injury ?? {}).some((m) => m.status === 'bloqueado')), `${id}/script`)
      assert.ok(skill[id]!.exercises.some((e) => e.injury), `${id}/skill`)
      assert.ok((skill[id]!.injuryRules ?? []).length > 0, `${id}/skill injuryRules`)
    }

    // avançado: só reporta a diferença skill × script (≈ 87 × 80), não falha
    const adv = { skill: skill['nxt-lift-avancado']!.exercises.length, script: script['nxt-lift-avancado'].exercises.length }
    t.diagnostic(`avançado: skill ${adv.skill} × script ${adv.script} exercícios`)
    for (const g of GENERATORS)
      for (const r of [script[g.id], skill[g.id]])
        if (r?.unparsed.length) t.diagnostic(`${g.id}/${r.origin}: ${r.unparsed.length} unparsed`)

    // mapa de cópias: todo caminho existe (exceto a fonte única, que ainda não foi criada)
    const repoRoot = { app: roots.app, mastra: roots.mastra, agents: roots.agents, 'vault-nxt': vaultNxt }
    for (const g of GENERATORS)
      for (const c of copiesOf(g.id)) {
        if (c.copy === 'fonte-unica') continue
        if (c.repo === 'vault-nxt' && !existsSync(vaultNxt)) continue
        assert.ok(existsSync(join(repoRoot[c.repo], c.path)), `${g.id}: ${c.repo}:${c.path} não existe`)
      }
  } finally {
    const after = await gitInfos(roots)
    for (const r of ['app', 'mastra', 'agents'] as const) assert.deepEqual(after[r].changes, before[r].changes, `${r}: git status mudou`)
  }
})
