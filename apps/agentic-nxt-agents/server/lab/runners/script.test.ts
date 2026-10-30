import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Roots } from '@agentic-os/nxt-domain'
import type { RunInput, TargetOption } from '../types.js'
import { generateWithScript } from './script.js'
import { liftPackageLevel, liftScriptInputs, weeksUntil } from './script-worker.js'

test('adaptador da musculação: nível do pacote, tempo/semana no limite, dias e lesões', () => {
  assert.deepEqual(liftPackageLevel('nxt-lift-advanced-lesao-script'), { base: 'avancado', lesao: true })
  assert.throws(() => liftPackageLevel('nxt-lift-warmup-script'), /desconhecido/)
  const warn: string[] = []
  const out = liftScriptInputs({ freq: 3, tempo: 45, days: ['Segunda', 'Quarta', 'Sexta'], joints: ['ombro', 'lombar/coluna', 'outra articulação'] }, 'nxt-lift-advanced-lesao-script', 6, 7, warn)
  assert.deepEqual(out, { freq: 3, tempo: 60, semana: 6, seed: 7, dias: [1, 3, 5], lesoes: ['ombro', 'lombar'] })
  assert.match(warn[0], /tempo 45 min ajustado para 60/)
  const inter = liftScriptInputs({ freq: 2, tempo: 60, days: [], joints: ['joelho'] }, 'nxt-lift-intermediate-script', 6, 1)
  assert.deepEqual(inter, { freq: 2, tempo: 60, semana: 5, seed: 1 }) // sem -lesao: lesões não passam
  assert.equal(weeksUntil('2026-11-30', '2026-10-30'), 5)
})

// Cenário "Gerar com o script determinístico": roda o gerador real do nxtapp-vps (só leitura).
const VPS = join(homedir(), 'code', 'nxtapp-vps')
const hasVps = existsSync(join(VPS, 'packages/nxt-lift-advanced-script/src/generate.ts')) && existsSync(join(VPS, 'apps/nxt-agents/node_modules/zod'))

test('mesma anamnese + seed 4242 duas vezes → treinos idênticos', { skip: !hasVps && 'nxtapp-vps com deps não encontrado' }, async () => {
  const roots: Roots = { app: join(homedir(), 'code', 'nxt-app-workout'), mastra: VPS, agents: join(homedir(), 'code', 'nxt-training-agents') }
  const target: TargetOption = { kind: 'script', id: 'nxt-lift-advanced-script', label: 's', group: 'g', addons: true, product: 'weight-training' }
  const input: RunInput = {
    product: 'weight-training',
    anamnese: { skillLevel: 'advanced', injury: 'none', jointLimitation: [], sessionTime: 'over-60', weeklyDays: '4', availableDays: ['mon', 'tue', 'thu', 'fri'] },
    semana: 1,
    seed: 4242,
    includeWarmup: true,
    includeMobility: true,
    mobilityMinutes: 10,
  }
  const [a, b] = [await generateWithScript(input, target, roots), await generateWithScript(input, target, roots)]
  assert.ok(a.markdown.startsWith('# Semana 1'))
  assert.equal(a.markdown, b.markdown)
  assert.deepEqual(a.json, b.json)
  assert.equal(a.seed, 4242)
  assert.equal(a.costUsd, 0)
  assert.ok(((a.json as { workouts: unknown[] }).workouts ?? []).length === 4)
  const other = await generateWithScript({ ...input, seed: 4243 }, target, roots)
  assert.notEqual(other.markdown, a.markdown)
})

test('anamnese inválida vira erro legível do gerador', { skip: !hasVps && 'nxtapp-vps com deps não encontrado' }, async () => {
  const roots: Roots = { app: '/a', mastra: VPS, agents: '/g' }
  const target: TargetOption = { kind: 'script', id: 'nxt-lift-beginer-script', label: 's', group: 'g', addons: true, product: 'weight-training' }
  const input: RunInput = { product: 'weight-training', anamnese: { skillLevel: 'pro' }, semana: 1, seed: 1, includeWarmup: false, includeMobility: false, mobilityMinutes: 10 }
  await assert.rejects(generateWithScript(input, target, roots), /anamnese inválida para musculação.*skillLevel/)
})
