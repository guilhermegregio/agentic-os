import type { ProductId } from '@agentic-os/nxt-domain'
import type { WorkKind } from './types.js'

/** Sem acento e minúsculo, para casar palavras do pedido. */
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/**
 * Produto do pedido quando a tela não disse: "força para corredores" antes de
 * "corrida" (o texto de um contém palavras do outro); o resto é musculação.
 */
export function inferProduct(text: string): ProductId {
  const t = fold(text)
  if (/forca (p\/|para|pra) corredor|strength.runners|fortalecimento.*corr/.test(t)) return 'strength-runners'
  if (/\b(corrida|correr|maratona|meia.maratona|pace|rodagem|longao|nxt run|running)\b|\b\d+ ?km\b/.test(t)) return 'running'
  return 'weight-training'
}

export function inferKind(text: string): WorkKind {
  const t = fold(text)
  if (/\bskill\b.*\bscript\b|\bvira(r)? script\b|sem ia\b/.test(t)) return 'skill→script'
  if (/\b(pergunta|opcao|opcoes|anamnese|preferencia|resumo do plano)\b/.test(t)) return 'anamnese'
  if (/\b(novo gerador|nova versao|novo agent|criar (um|uma) (gerador|versao|agent))\b/.test(t)) return 'novo-agent'
  if (/\b(conserto|consertar|quebrad|drift|verify|desencontrad)/.test(t)) return 'sync'
  return 'atualizar-agent'
}

/** Título curto: primeira frase do pedido. */
export function titleOf(text: string): string {
  const first = text.trim().split(/\n|(?<=[.!?])\s/)[0].trim()
  const t = first.length > 90 ? `${first.slice(0, 87).trimEnd()}…` : first
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Slug para branch e plano: até 5 palavras do título. */
export function slugOf(text: string): string {
  const words = fold(text)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['para', 'com', 'que', 'nao', 'uma', 'dos', 'das', 'ainda', 'aparece'].includes(w))
  return words.slice(0, 5).join('-') || 'ajuste'
}
