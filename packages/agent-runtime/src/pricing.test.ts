import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addUsage, contextWindow, costOf, emptyTally, normalizeModel } from './pricing.js'

const M = 1_000_000

test('costOf: input + output + leitura e escrita de cache (5m) do Opus 5', () => {
  const usage = { input_tokens: M, output_tokens: M, cache_read_input_tokens: M, cache_creation_input_tokens: M }
  // 5 + 25 + 0.1×5 + 1.25×5
  assert.equal(costOf(usage, 'claude-opus-5'), 36.75)
})

test('costOf: escrita 1h custa 2× input e speed fast usa o preço alternativo', () => {
  assert.equal(costOf({ cache_creation: { ephemeral_1h_input_tokens: M } }, 'claude-opus-5'), 10)
  assert.equal(costOf({ input_tokens: M, speed: 'fast' }, 'claude-opus-5'), 10)
})

test('costOf: modelo desconhecido ou usage ausente custa zero', () => {
  assert.equal(costOf({ input_tokens: M }, 'gpt-x'), 0)
  assert.equal(costOf(undefined, 'claude-opus-5'), 0)
})

test('normalizeModel: tira [1m], sufixo de data e prefixo de provider', () => {
  assert.equal(normalizeModel('claude-opus-5[1m]'), 'claude-opus-5')
  assert.equal(normalizeModel('claude-haiku-4-5-20251001'), 'claude-haiku-4-5')
  assert.equal(normalizeModel('us.anthropic.claude-sonnet-4-6'), 'claude-sonnet-4-6')
  assert.equal(contextWindow('claude-haiku-4-5'), 200_000)
})

test('addUsage: acumula tokens e custo; contexto é o da última chamada', () => {
  const t = emptyTally()
  addUsage(t, { input_tokens: 100, output_tokens: 10 }, 'claude-opus-5')
  addUsage(t, { input_tokens: 50, cache_read_input_tokens: 20 }, 'claude-opus-5')
  assert.equal(t.input, 150)
  assert.equal(t.output, 10)
  assert.equal(t.contextTokens, 70)
  assert.ok(Math.abs(t.costUsd - (150 * 5 + 10 * 25 + 20 * 0.5) / M) < 1e-12)
})
